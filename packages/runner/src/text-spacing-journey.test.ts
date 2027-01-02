import type { Page } from '@clear-a11y/browser';
import { FindingSchema, parseFlow, type Flow, type FlowStep } from '@clear-a11y/core';
import {
  ClickDeclinedError,
  runFlowSteps,
  type ClickLeaf,
  type FlowDriver,
} from '@clear-a11y/crawler';
import { TEXT_SPACING_CSS } from '@clear-a11y/engine-visual';
import type { JourneyReplay, JourneyReplayInput } from './flow-restore.js';
import { laterStepReplays } from './flow-run.js';
import {
  actsOnTarget,
  blockedReason,
  nextScanStep,
  runTextSpacingJourney,
  stepBlockedFinding,
  stepBlockedState,
  stepEvidenceText,
  textSpacingJourneyEnabled,
  textSpacingStepBlockedRule,
  waitsToShow,
  type JourneyPageReads,
  type StepTargetState,
  type TargetMeasure,
} from './text-spacing-journey.js';

const TYPED = 'KX19-PLATE-42';

function flowOf(steps: unknown[], extra: Record<string, unknown> = {}): Flow {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'permit',
    name: 'Renew a parking permit',
    start: 'https://council.test/sign-in',
    steps,
    ...extra,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

// 0 type, 1 type literal, 2 click Sign in, 3 waitFor text, 4 click Continue, 5 waitFor url, 6 scan
const permit = flowOf([
  { do: 'type', target: { label: 'Email' }, value: '${env:CLEAR_A11Y_FLOW_PERMIT_USER}' },
  { do: 'type', target: { label: 'Vehicle registration' }, value: TYPED },
  { do: 'click', target: { role: 'button', name: 'Sign in' } },
  { do: 'waitFor', text: 'Renew your parking permit' },
  { do: 'click', target: { role: 'link', name: 'Continue' } },
  { do: 'waitFor', url: 'permit-review' },
  { do: 'scan', state: 'review' },
]);
/** The live run's click elements for the permit flow's two clicks (the gates here are fakes). */
const LIVE_LEAVES: ReadonlyMap<number, ClickLeaf | null> = new Map([
  [2, { path: [] }],
  [4, { path: [] }],
]);
const step = (i: number): FlowStep => {
  const s = permit.steps[i];
  if (!s) throw new Error(`no step ${i}`);
  return s;
};

const hitTest = (over: Partial<TargetMeasure> = {}): TargetMeasure => ({
  inView: true,
  clipped: false,
  scrolls: false,
  hit: 'self',
  ...over,
});
const one = (measure: TargetMeasure): StepTargetState => ({ found: 1, visible: 1, measure });

describe('blockedReason', () => {
  const click = step(4);
  const wait = step(3);

  it('names why an acting step’s one target could not be used', () => {
    expect(blockedReason(click, one(hitTest({ hit: 'other', coveredBy: '#note' })))).toEqual({
      reason: 'covered',
      coveredBy: '#note',
    });
    expect(blockedReason(click, one(hitTest({ clipped: true, hit: 'none' })))).toEqual({
      reason: 'clipped',
    });
    expect(blockedReason(click, one(hitTest({ inView: false, hit: 'none' })))).toEqual({
      reason: 'out-of-view',
    });
    expect(blockedReason(click, { found: 1, visible: 0 })).toEqual({ reason: 'hidden' });
  });

  it('finds nothing blocked when the target is usable, missing, ambiguous or scrollable', () => {
    expect(blockedReason(click, one(hitTest()))).toBeUndefined();
    expect(blockedReason(click, one(hitTest({ hit: 'through' })))).toBeUndefined();
    expect(blockedReason(click, one(hitTest({ hit: 'none' })))).toBeUndefined();
    expect(blockedReason(click, one(hitTest({ scrolls: true, hit: 'other' })))).toBeUndefined();
    // Not found at all: a stale flow, not a barrier.
    expect(blockedReason(click, { found: 0, visible: 0 })).toBeUndefined();
    expect(blockedReason(click, { found: 2, visible: 0 })).toBeUndefined();
    expect(blockedReason(click, { found: 2, visible: 2 })).toBeUndefined();
    expect(blockedReason(click, undefined)).toBeUndefined();
  });

  it('reports a wait for content that is on the page but never shows', () => {
    expect(blockedReason(wait, { found: 1, visible: 0 })).toEqual({ reason: 'never-visible' });
    expect(blockedReason(wait, { found: 0, visible: 0 })).toBeUndefined();
    expect(blockedReason(wait, { found: 1, visible: 1 })).toBeUndefined();
  });

  it('never reports steps without a target', () => {
    for (const i of [5, 6]) {
      expect(actsOnTarget(step(i)) || waitsToShow(step(i))).toBe(false);
      expect(blockedReason(step(i), { found: 1, visible: 0 })).toBeUndefined();
    }
  });
});

describe('finding text', () => {
  it('describes steps with placeholders only, never literal typed text', () => {
    expect(stepEvidenceText(step(0))).toBe(
      'type into label "Email": ${env:CLEAR_A11Y_FLOW_PERMIT_USER}',
    );
    expect(stepEvidenceText(step(1))).toBe('type into label "Vehicle registration": (typed text)');
    expect(stepEvidenceText(step(4))).toBe('click link "Continue"');
  });

  it('labels the state by the next scan step and the failed step’s number', () => {
    expect(nextScanStep(permit, 4)?.state).toBe('review');
    expect(stepBlockedState(permit, 4)).toBe('permit/review>text-spacing#step-5');
  });

  it('builds a likely 1.4.12 finding from the runner, with the step and reason as evidence', () => {
    const finding = stepBlockedFinding({
      flow: permit,
      index: 4,
      url: 'https://council.test/permit-details',
      viewport: 'desktop',
      target: { selector: '#continue', role: 'link', name: 'Continue' },
      blocked: { reason: 'covered', coveredBy: '#permit-note' },
    });
    expect(() => FindingSchema.parse(finding)).not.toThrow();
    expect(finding).toMatchObject({
      ruleId: 'visual/text-spacing-step-blocked',
      wcag: ['1.4.12'],
      tier: 'likely',
      engine: 'runner',
      page: {
        url: 'https://council.test/permit-details',
        state: 'permit/review>text-spacing#step-5',
        viewport: 'desktop',
      },
      target: { selector: '#continue', role: 'link', name: 'Continue' },
      evidence: {
        data: {
          flow: 'permit',
          step: 5,
          action: 'click link "Continue"',
          reason: 'covered',
          coveredBy: '#permit-note',
        },
      },
    });
    expect(finding.message).toContain('#continue is covered by #permit-note');
    expect(textSpacingStepBlockedRule.tier).toBe('likely');
  });

  it('never puts a literal typed value in a finding for a type step', () => {
    const finding = stepBlockedFinding({
      flow: permit,
      index: 1,
      url: 'https://council.test/permit-details',
      viewport: 'desktop',
      target: { selector: '#vehicle', role: 'textbox', name: 'Vehicle registration' },
      blocked: { reason: 'hidden' },
    });
    expect(JSON.stringify(finding)).not.toContain(TYPED);
    expect(finding.evidence.data?.['coveredBy']).toBeUndefined();
  });
});

/** A fake restorer gate: each replay answers from `answers`, in order. */
function fakeGate(answers: (JourneyReplay | 'refused' | undefined)[]) {
  const asked: JourneyReplayInput[] = [];
  const released: string[] = [];
  const gate = {
    async replay(input: JourneyReplayInput) {
      asked.push(input);
      return answers.shift();
    },
    async release(page: Page) {
      released.push(page.url());
    },
    /** The step's budget: every read is given `leftMs`; none is started when it is 0. */
    leftMs: Number.POSITIVE_INFINITY,
    async read<T>(work: (leftMs: number) => Promise<T | undefined>): Promise<T | undefined> {
      if (gate.leftMs <= 0) return undefined;
      return work(gate.leftMs).catch(() => undefined);
    },
  };
  return { gate, asked, released };
}

const pageAt = (url: string): Page => ({ url: () => url }) as unknown as Page;

function fakeReads(
  state: StepTargetState | undefined,
  identity = { selector: '#continue', role: 'link', name: 'Continue' },
): JourneyPageReads & { measured: number; identified: number; waits: number[] } {
  const reads = {
    measured: 0,
    identified: 0,
    async measure() {
      reads.measured++;
      return state;
    },
    waits: [] as number[],
    async identify(_page: Page, _step: FlowStep, waitMs: number) {
      reads.identified++;
      reads.waits.push(waitMs);
      return identity;
    },
  };
  return reads;
}

describe('runTextSpacingJourney', () => {
  const details = 'https://council.test/permit-details';
  const covered = one(hitTest({ hit: 'other', coveredBy: '#permit-note' }));

  it('replays the journey with the spacing, then a control up to the failed step, and reports it', async () => {
    const control: JourneyReplay = { completed: true, page: pageAt(details) };
    const { gate, asked, released } = fakeGate([
      { completed: false, step: 4, page: pageAt(details) },
      control,
    ]);
    const reads = fakeReads(covered);
    // The control's beforeStep reads the step's element before it acts.
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) return { completed: false, step: 4, page: pageAt(details) };
      await input.beforeStep?.(pageAt(details), step(3), 3);
      await input.beforeStep?.(pageAt(details), step(4), 4);
      return control;
    }) as typeof gate.replay;
    const outcome = await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      clickLeaves: LIVE_LEAVES,
      gate,
      reads,
    });
    expect(asked.map((a) => [a.steps, a.style])).toEqual([
      [6, TEXT_SPACING_CSS],
      [5, undefined],
    ]);
    expect(reads.identified).toBe(1);
    expect(released).toEqual([details, details]);
    expect(outcome.kind).toBe('finding');
    if (outcome.kind === 'finding') {
      expect(outcome.finding.target.selector).toBe('#continue');
      expect(outcome.finding.page.state).toBe('permit/review>text-spacing#step-5');
    }
  });

  it('reports nothing when the journey completes with the spacing', async () => {
    const { gate, asked, released } = fakeGate([{ completed: true, page: pageAt(details) }]);
    const outcome = await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      clickLeaves: LIVE_LEAVES,
      gate,
      reads: fakeReads(covered),
    });
    expect(outcome).toEqual({ kind: 'clear' });
    expect(asked).toHaveLength(1);
    expect(released).toEqual([details]);
  });

  it('is not run when it gets no replay at all', async () => {
    const { gate } = fakeGate(['refused']);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate,
        reads: fakeReads(covered),
      }),
    ).toEqual({ kind: 'not-run' });
  });

  it('gives no result, and takes no control replay, when the target wasn’t found or was usable', async () => {
    for (const state of [{ found: 0, visible: 0 }, one(hitTest()), undefined]) {
      const { gate, asked } = fakeGate([{ completed: false, step: 4, page: pageAt(details) }]);
      const outcome = await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate,
        reads: fakeReads(state),
      });
      expect(outcome).toEqual({ kind: 'incomplete', reason: 'incomplete' });
      expect(asked).toHaveLength(1);
    }
  });

  it('gives no result for a step without a target, or a replay that could not be used', async () => {
    const urlWait = fakeGate([{ completed: false, step: 5, page: pageAt(details) }]);
    const reads = fakeReads(covered);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate: urlWait.gate,
        reads,
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
    expect(reads.measured).toBe(0);
    expect(urlWait.released).toEqual([details]);
    const unusable = fakeGate([undefined]);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate: unusable.gate,
        reads,
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
  });

  it('gives no result when the control fails too, and cap when no replay is left for it', async () => {
    const failsToo = fakeGate([
      { completed: false, step: 4, page: pageAt(details) },
      { completed: false, step: 4, page: pageAt(details) },
    ]);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate: failsToo.gate,
        reads: fakeReads(covered),
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
    expect(failsToo.released).toHaveLength(2);
    const noControl = fakeGate([{ completed: false, step: 4, page: pageAt(details) }, 'refused']);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate: noControl.gate,
        reads: fakeReads(covered),
      }),
    ).toEqual({ kind: 'incomplete', reason: 'cap' });
  });

  it('cuts the control replay’s wait for the step’s element to the step’s time left', async () => {
    const { gate, asked } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) return { completed: false, step: 4, page: pageAt(details) };
      // Near the deadline: 250 ms left when the control reaches the failed step.
      gate.leftMs = 250;
      await input.beforeStep?.(pageAt(details), step(4), 4);
      return { completed: true, page: pageAt(details) };
    }) as typeof gate.replay;
    const reads = fakeReads(covered);
    const outcome = await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      clickLeaves: LIVE_LEAVES,
      gate,
      reads,
    });
    expect(reads.waits).toEqual([250]);
    expect(outcome.kind).toBe('finding');
  });

  it('reads nothing once the step’s time is up, and gives no result', async () => {
    const { gate, asked } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) return { completed: false, step: 4, page: pageAt(details) };
      gate.leftMs = 0;
      await input.beforeStep?.(pageAt(details), step(4), 4);
      return { completed: true, page: pageAt(details) };
    }) as typeof gate.replay;
    const reads = fakeReads(covered);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate,
        reads,
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
    expect(reads.identified).toBe(0);
  });

  it('never reports a step the click check declined to click: it is not checked', async () => {
    for (const declined of ['nested', 'shadow', 'moved', 'leaf', 'unknown', 'setup'] as const) {
      const { gate, asked, released } = fakeGate([
        { completed: false, step: 4, page: pageAt(details), declined },
        { completed: true, page: pageAt(details) },
      ]);
      // The target even measures as covered: the decline still decides.
      const reads = fakeReads(covered);
      const outcome = await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate,
        reads,
      });
      expect(outcome).toEqual({ kind: 'incomplete', reason: 'incomplete' });
      // No measurement and no control replay.
      expect(reads.measured).toBe(0);
      expect(asked).toHaveLength(1);
      expect(released).toEqual([details]);
    }
  });

  it('measures on its own when the click point was on something drawn over the target', async () => {
    const { gate, asked } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) {
        return { completed: false, step: 4, page: pageAt(details), declined: 'outside' };
      }
      await input.beforeStep?.(pageAt(details), step(4), 4);
      return { completed: true, page: pageAt(details) };
    }) as typeof gate.replay;
    const outcome = await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      clickLeaves: LIVE_LEAVES,
      gate,
      reads: fakeReads(covered),
    });
    expect(outcome.kind).toBe('finding');
    // Not covered by the measurement: no finding, whatever the click check said.
    const usable = fakeGate([
      { completed: false, step: 4, page: pageAt(details), declined: 'outside' },
    ]);
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate: usable.gate,
        reads: fakeReads(one(hitTest())),
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
  });

  it('declines every click with an empty map of click elements, and gives no result', async () => {
    // The replay runs the crawler's real step loop. The fake element does what the click check
    // does first when no element is recorded for the step (`expect: null`): it declines, and
    // nothing is pressed (shown in a browser in click-landing.integration.test.ts).
    const none: ReadonlyMap<number, ClickLeaf | null> = new Map();
    const expected: unknown[] = [];
    const pressed: number[] = [];
    const element = {
      click: async (_t: number, leaf?: { expect?: ClickLeaf | null }) => {
        expected.push(leaf?.expect);
        if (leaf?.expect === null) throw new ClickDeclinedError('leaf');
        pressed.push(1);
      },
      fill: async () => undefined,
      fieldInfo: async () => ({ type: 'text', autocomplete: null }),
      describe: async () => ({ field: false }),
    };
    const driver = {
      url: () => 'https://council.test/sign-in',
      goto: async () => undefined,
      find: async () => element,
      settle: async () => undefined,
    } as unknown as FlowDriver;
    const { gate, asked, released } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      const result = await runFlowSteps(
        driver,
        { ...permit, steps: permit.steps.slice(0, input.steps) },
        {
          values: new Map([
            [0, 'reader'],
            [1, TYPED],
          ]),
          allowedOrigins: ['https://council.test'],
          onScan: async () => undefined,
          clickLeaves: input.clickLeaves,
        },
      );
      if (result.ok) return { completed: true, page: pageAt(details) };
      return {
        completed: false,
        step: result.step,
        page: pageAt(details),
        ...(result.declined ? { declined: result.declined } : {}),
      };
    }) as typeof gate.replay;
    const reads = fakeReads(covered);
    const outcome = await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      clickLeaves: none,
      gate,
      reads,
    });
    expect(asked.map((a) => a.clickLeaves)).toEqual([none]);
    // The first click (step 3) asked for an element it can't have, declined, and pressed nothing.
    expect(expected).toEqual([null]);
    expect(pressed).toEqual([]);
    expect(outcome).toEqual({ kind: 'incomplete', reason: 'incomplete' });
    expect(reads.measured).toBe(0);
    expect(released).toEqual([details]);
  });

  it('passes the live run’s click elements to both replays', async () => {
    const clickLeaves = new Map([[4, { path: [{ index: 0, tag: 'span', print: '0a1b2c3d' }] }]]);
    const { gate, asked } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) return { completed: false, step: 4, page: pageAt(details) };
      await input.beforeStep?.(pageAt(details), step(4), 4);
      return { completed: true, page: pageAt(details) };
    }) as typeof gate.replay;
    await runTextSpacingJourney({
      flow: permit,
      scanIndex: 6,
      viewport: 'desktop',
      gate,
      reads: fakeReads(covered),
      clickLeaves,
    });
    expect(asked.map((a) => a.clickLeaves)).toEqual([clickLeaves, clickLeaves]);
  });

  it('gives no result when the control reached the step at another address', async () => {
    const { gate, asked } = fakeGate([]);
    gate.replay = (async (input: JourneyReplayInput) => {
      asked.push(input);
      if (asked.length === 1) return { completed: false, step: 4, page: pageAt(details) };
      await input.beforeStep?.(pageAt('https://council.test/other'), step(4), 4);
      return { completed: true, page: pageAt('https://council.test/other') };
    }) as typeof gate.replay;
    expect(
      await runTextSpacingJourney({
        flow: permit,
        scanIndex: 6,
        viewport: 'desktop',
        clickLeaves: LIVE_LEAVES,
        gate,
        reads: fakeReads(covered),
      }),
    ).toEqual({ kind: 'incomplete', reason: 'incomplete' });
  });
});

describe('where the check runs', () => {
  it('runs only with engine-visual and its text spacing checks on', () => {
    expect(textSpacingJourneyEnabled([{ name: 'engine-visual' }], undefined)).toBe(true);
    expect(textSpacingJourneyEnabled([{ name: 'engine-static' }], undefined)).toBe(false);
    expect(textSpacingJourneyEnabled([{ name: 'engine-visual' }], { textSpacing: false })).toBe(
      false,
    );
  });

  it('goes to the last scan step that may get replays', () => {
    const twoScans = flowOf([
      { do: 'scan', state: 'sign-in' },
      { do: 'click', target: { role: 'button', name: 'Sign in' } },
      { do: 'scan', state: 'basket' },
      { do: 'click', target: { role: 'button', name: 'Place order' } },
      { do: 'scan', state: 'done' },
    ]);
    // "Place order" stops replays at the last step (Amendment 1), so "basket" is the last one.
    expect(laterStepReplays(twoScans, 0, 6)).toBe(true);
    expect(laterStepReplays(twoScans, 2, 6)).toBe(false);
    expect(laterStepReplays(twoScans, 4, 6)).toBe(false);
    // With "restore": "none" no step gets replays.
    expect(laterStepReplays(flowOf(twoScans.steps, { restore: 'none' }), 0, 6)).toBe(false);
  });
});
