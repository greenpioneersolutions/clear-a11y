import type { FlowRun } from '@clear-a11y/core';
import { sampleFlowsResult, sampleResult } from '../test/sample.js';
import {
  engineNotRunReason,
  flowCounts,
  replaysSaid,
  flowSarifProperties,
  flowView,
  flowViews,
  sentence,
} from './flows.js';

describe('flowViews', () => {
  const result = sampleFlowsResult();
  const [checkout, signIn, admin] = flowViews(result);

  it('is empty when no flow ran', () => {
    expect(flowViews(sampleResult())).toEqual([]);
  });

  it('numbers the flows in result order', () => {
    expect([checkout?.n, signIn?.n, admin?.n]).toEqual([1, 2, 3]);
    expect(checkout?.id).toBe('checkout');
    expect(checkout?.file).toBe('flows/checkout.json');
  });

  it('says where a stopped flow stopped, and why', () => {
    expect(checkout?.statusLabel).toBe('Stopped at step 4');
    expect(checkout?.reason).toBe('click button "Continue" failed: no element matched');
    expect(checkout?.summary).toBe(
      'Stopped at step 4: click button "Continue" failed: no element matched. 1 of 2 scan steps scanned, 1 of them only partly checked.',
    );
  });

  it('says a finished flow ran every step', () => {
    expect(signIn?.statusLabel).toBe('Finished');
    expect(signIn?.reason).toBeUndefined();
    expect(signIn?.summary).toBe('Finished: every step ran. 1 of 1 scan step scanned.');
  });

  it('says a flow that never started scanned nothing', () => {
    expect(admin?.statusLabel).toBe('Did not start');
    expect(admin?.summary).toBe(
      'Did not start: the environment variable ADMIN_PASSWORD is not set. 0 of 1 scan step scanned.',
    );
    expect(admin?.scans[0]?.explanation).toBe(
      'Not scanned: the flow did not start. It has no findings because nothing checked it.',
    );
  });

  it('keeps the step descriptions as recorded, placeholders and all', () => {
    expect(checkout?.steps.map((s) => s.description)).toContain(
      'type into label "Password": ${secret:pw}',
    );
  });

  it('never calls a step with engines not run fully checked', () => {
    const scan = checkout?.scans[0];
    expect(scan?.coverage).toBe('partly-checked');
    expect(scan?.label).toBe('Partly checked');
    expect(scan?.explanation).toBe(
      'Partly checked: 3 engines did not run, 1 engine did not finish, 1 error. Its 1 finding comes only from the engines that ran, so barriers the others look for may be missing.',
    );
  });

  it('gives each engine that did not run a reason', () => {
    const gaps = checkout?.scans[0]?.enginesNotRun ?? [];
    expect(gaps.map((g) => g.engine)).toEqual(['engine-keyboard', 'engine-states', 'ai-alt-text']);
    expect(gaps[0]?.reason).toMatch(/changes the page.*no replay was made/);
    expect(gaps[1]?.reason).toMatch(/changes the page.*no replay was made/);
    expect(gaps[2]?.reason).toMatch(/sends page content to a model/);
  });

  it('lists engines that ran but did not finish, without repeating engines that did not run', () => {
    expect(checkout?.scans[0]?.enginesIncomplete).toEqual([
      { engine: 'engine-at', reason: 'it ran out of its time budget' },
    ]);
  });

  it("links only that step's findings at the flow's viewport", () => {
    const scan = checkout?.scans[0];
    expect(scan?.findings.map((f) => [f.page.state, f.page.viewport])).toEqual([
      ['checkout/cart', 'desktop'],
    ]);
    expect(scan?.errors.map((e) => e.engine)).toEqual(['engine-visual']);
    expect(scan?.replaysSkipped).toMatch(/Place order/);
    expect(scan?.skippedControls).toEqual([{ selector: '#pay', name: 'Pay now' }]);
  });

  it('marks scan steps after the stop as not scanned, with no findings', () => {
    const scan = checkout?.scans[1];
    expect(scan?.coverage).toBe('not-scanned');
    expect(scan?.findings).toEqual([]);
    expect(scan?.explanation).toBe(
      'Not scanned: the flow stopped at step 4, before this step. It has no findings because nothing checked it.',
    );
  });

  it('says so when the flow stopped at the scan step itself', () => {
    const run: FlowRun = {
      id: 'f',
      name: 'F',
      viewport: 'desktop',
      status: 'stopped',
      steps: [],
      stopped: { step: 2, reason: 'the page went to another address while it was scanned' },
      scans: [{ step: 2, state: 'f/a', status: 'not-scanned' }],
    };
    expect(flowView(run, 1, { findings: [], errors: [] }).scans[0]?.explanation).toMatch(
      /^Not scanned: the flow stopped at this step\./,
    );
  });

  it('says every engine ran only when none was left out, none stopped short and none failed', () => {
    const scan = signIn?.scans[0];
    expect(scan?.coverage).toBe('every-engine');
    expect(scan?.label).toBe('Scanned by every engine');
    expect(scan?.explanation).toBe('Every engine of this scan ran here and finished: 1 finding.');
  });

  it('does not count a too-little-text note as a gap', () => {
    const run = result.flows?.[1] as FlowRun;
    const view = flowView(run, 1, {
      findings: [],
      errors: [],
      incompletePages: [
        {
          url: 'http://127.0.0.1:4173/account.html',
          state: 'sign-in/account',
          viewport: 'desktop',
          engine: 'engine-at',
          reason: 'too-little-text',
          ruleId: 'at/page-language-mismatch',
        },
      ],
    });
    expect(view.scans[0]?.coverage).toBe('every-engine');
  });

  it('names the rules when only some of an engine was cut short', () => {
    const run = result.flows?.[1] as FlowRun;
    const view = flowView(run, 1, {
      findings: [],
      errors: [],
      incompletePages: [
        {
          url: 'http://127.0.0.1:4173/account.html',
          state: 'sign-in/account',
          viewport: 'desktop',
          engine: 'engine-visual',
          reason: 'cap',
          ruleId: 'visual/target-size',
        },
      ],
    });
    expect(view.scans[0]?.enginesIncomplete).toEqual([
      {
        engine: 'engine-visual',
        reason: 'it reached a limit and left some items unchecked (rules: visual/target-size)',
      },
    ]);
  });
});

describe('engineNotRunReason', () => {
  it('explains a page-changing engine with no replay available', () => {
    const reason = engineNotRunReason('engine-widgets', {});
    expect(reason).toMatch(/^it changes the page, so it needs a replay of this step/);
    expect(reason).toMatch(/none was left for it, or its replay failed/);
  });
  it('explains personas like AI judges', () => {
    expect(engineNotRunReason('persona-screen-reader', {})).toMatch(/model/);
  });
  it('names the setting that would run it when the replays ran out (Amendment 2)', () => {
    const reason = engineNotRunReason('engine-states', {
      replays: { limit: 3, used: 3, failed: 0 },
    });
    expect(reason).toMatch(/none was left for it \(3 at this step\)/);
    expect(reason).toContain('flows.maxReplaysPerScan');
    expect(
      engineNotRunReason('engine-widgets', { replays: { limit: 0, used: 0, failed: 0 } }),
    ).toMatch(/flows\.maxReplaysPerScan is 0/);
  });
  it("says what the runner's joined checks are", () => {
    expect(engineNotRunReason('hover-links', {})).toMatch(
      /^it is the check of links shown on hover/,
    );
    expect(engineNotRunReason('tab-walk-zoom', {})).toMatch(/Tab walk at 400% zoom/);
    expect(engineNotRunReason('bypass-navigation', {})).toMatch(/skip repeated navigation/);
  });
  it('says when the text spacing journey check runs (ADR 0035, Amendment 6)', () => {
    const reason = engineNotRunReason('text-spacing-journey', {
      replays: { limit: 3, used: 3, failed: 0 },
    });
    expect(reason).toMatch(/^it is the text spacing journey check/);
    expect(reason).toContain('flows.maxReplaysPerScan is above 3');
    expect(reason).not.toContain('changes the page');
    expect(
      engineNotRunReason('text-spacing-journey', {
        replaysSkipped: 'the flow sets "restore": "none"',
      }),
    ).toMatch(/no replay of this step was made$/);
  });
});

describe('replays of a scan step (ADR 0035, Amendment 2)', () => {
  it('says how many replays were used of the limit, and how many failed', () => {
    expect(replaysSaid({ limit: 3, used: 2, failed: 0 }, 0)).toBe('2 of 3 replays used');
    expect(replaysSaid({ limit: 1, used: 1, failed: 1 }, 0)).toBe(
      '1 of 1 replay used, 1 of them failed',
    );
  });

  it('names the setting when the limit was reached and engines did not run', () => {
    expect(replaysSaid({ limit: 3, used: 3, failed: 0 }, 2)).toBe(
      '3 of 3 replays used. A higher flows.maxReplaysPerScan in your configuration would run more engines here',
    );
    expect(replaysSaid({ limit: 0, used: 0, failed: 0 }, 0)).toBe('No replays at this step');
  });

  it('shows the replays on the step view, with no hint when replays were skipped', () => {
    const [checkout, signIn] = flowViews(sampleFlowsResult());
    expect(signIn?.scans[0]?.replays).toEqual({ limit: 3, used: 3, failed: 1 });
    expect(signIn?.scans[0]?.replaysSaid).toBe('3 of 3 replays used, 1 of them failed');
    expect(checkout?.scans[0]?.replaysSaid).toBe('No replays at this step');
  });

  it("counts findings of states opened at the step as the step's", () => {
    const run: FlowRun = {
      id: 'f',
      name: 'F',
      viewport: 'desktop',
      status: 'completed',
      steps: [],
      scans: [{ step: 2, state: 'f/a', status: 'scanned' }],
    };
    const base = sampleFlowsResult().findings[0]!;
    const at = (state: string) => ({ ...base, page: { ...base.page, state, viewport: 'desktop' } });
    const view = flowView(run, 1, {
      findings: [at('f/a'), at('f/a>dialog:open#terms'), at('f/ab'), at('f/b')],
      errors: [],
    });
    expect(view.scans[0]?.findings.map((f) => f.page.state)).toEqual([
      'f/a',
      'f/a>dialog:open#terms',
    ]);
  });
});

describe('flowCounts', () => {
  it('counts finished, stopped and not-started runs', () => {
    expect(flowCounts(flowViews(sampleFlowsResult()))).toBe(
      '1 finished, 1 stopped, 1 did not start',
    );
  });
});

describe('sentence', () => {
  it('ends text with one full stop', () => {
    expect(sentence('it failed')).toBe('it failed.');
    expect(sentence('it failed. ')).toBe('it failed.');
    expect(sentence('why?')).toBe('why?');
  });
  it('handles a long adversarial string quickly', () => {
    expect(sentence(`${'.'.repeat(50_000)}x`)).toMatch(/x\.$/);
  });
});

describe('flowSarifProperties', () => {
  it('carries the summary, counts and gaps, never the findings themselves', () => {
    const [checkout] = flowSarifProperties(flowViews(sampleFlowsResult()));
    expect(checkout).toMatchObject({
      id: 'checkout',
      status: 'stopped',
      reason: 'click button "Continue" failed: no element matched',
    });
    expect(checkout?.scans[0]).toMatchObject({
      step: 3,
      state: 'checkout/cart',
      coverage: 'partly-checked',
      findings: 1,
      skippedControls: [{ selector: '#pay', name: 'Pay now' }],
    });
    expect(checkout?.scans[1]).toEqual({
      step: 6,
      state: 'checkout/paid',
      coverage: 'not-scanned',
      summary:
        'Not scanned: the flow stopped at step 4, before this step. It has no findings because nothing checked it.',
      findings: 0,
    });
  });
});
