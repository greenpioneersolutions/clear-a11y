import type { Engine, Page } from '@clear-a11y/browser';
import {
  createFinding,
  describeFlowStep,
  describeFlowTarget,
  flowState,
  parseFlowValue,
  type Finding,
  type Flow,
  type FlowStep,
  type RuleMeta,
} from '@clear-a11y/core';
import type { ClickLeaf } from '@clear-a11y/crawler';
import { parseVisualConfig, TEXT_SPACING_CSS } from '@clear-a11y/engine-visual';
import type { JourneyReplay, JourneyReplayInput } from './flow-restore.js';
import { RUNNER_ENGINE } from './page-titles.js';

/**
 * The text spacing journey check (ADR 0035, Amendment 6; SC 1.4.12, #212). People who need more
 * text spacing set it once, in a user style sheet or an extension, and it applies to every page of
 * a journey. engine-visual checks each scanned step as the journey leaves it; this check walks the
 * journey itself with the spacing on, and finds a step that works without the spacing but fails
 * with it: a "Continue" button covered by a label that grew, a link pushed out of a clipping box.
 *
 * At the flow's last `scan` step that gets replays, it takes one replay of the journey up to that
 * step with the WCAG spacing added to every document. When a step fails there, it reads what
 * stopped it (read-only), closes that replay, and takes one more replay without the spacing (the
 * control) up to that step. Only when the control completes the step, and the spacing replay failed
 * it with the same target found on the page and not usable, is there a `likely` finding. Both
 * replays keep every guard of a replay (they are made by the step's restorer) and count toward the
 * step's limit and budget, and both click the same element inside each target that the live run
 * clicked (`clickLeaves`). A click the click check declined (other than for something drawn over
 * the target) leaves the step not checked, never a finding.
 */

/** The check's name in a flow step's `enginesNotRun`. */
export const TEXT_SPACING_JOURNEY = 'text-spacing-journey';

/** The engine whose name turns the check on (it is a 1.4.12 check of the visual layer). */
const VISUAL_ENGINE = 'engine-visual';

export const textSpacingStepBlockedRule: RuleMeta = {
  id: 'visual/text-spacing-step-blocked',
  engine: RUNNER_ENGINE,
  wcag: ['1.4.12'],
  tier: 'likely',
  title: 'Recorded flow step fails only with text spacing applied',
  description:
    'A step of a recorded flow (a click, a field, a wait for content) works with the page’s own styles but fails with the WCAG text spacing applied (line height 1.5, letter spacing 0.12em, word spacing 0.16em, paragraph spacing 2em): its control is covered, pushed out of view, hidden or clipped, or the content it waits for never shows. People who use a text spacing style sheet or extension can’t finish the journey.',
  fix: 'Let the boxes along the journey grow with their text: use min-height instead of height, keep controls in the normal flow instead of at fixed offsets under text that can grow, and avoid overflow: hidden on fixed-size boxes that hold controls. Then walk the journey again with a text spacing bookmarklet.',
};

/** Rules the check reports, for `incompletePages` when it doesn't run or gives no result. */
export const TEXT_SPACING_JOURNEY_RULES: readonly string[] = [textSpacingStepBlockedRule.id];

/** The check's rules, for `allRules()`. */
export const textSpacingJourneyRules: RuleMeta[] = [textSpacingStepBlockedRule];

/**
 * Whether the check runs at all: engine-visual is on and its text spacing checks aren't turned off
 * (`visual.textSpacing: false`). Pure.
 */
export function textSpacingJourneyEnabled(
  engines: readonly Pick<Engine, 'name'>[],
  visualConfig: unknown,
): boolean {
  if (!engines.some((e) => e.name === VISUAL_ENGINE)) return false;
  try {
    return parseVisualConfig(visualConfig).textSpacing !== false;
  } catch {
    return false;
  }
}

/** Why a step's target couldn't be used with the spacing on: a fixed category, never page text. */
export type BlockedReason = 'covered' | 'out-of-view' | 'hidden' | 'clipped' | 'never-visible';

/**
 * A step's target, measured on the spacing replay's page where the step failed
 * (`measureStepTarget`). Counts and categories only; `coveredBy` is a selector.
 */
export interface StepTargetState {
  /** Elements the step's target matches, shown or not. */
  found: number;
  /** Of those, the ones Playwright counts as visible (a box, not `visibility: hidden`). */
  visible: number;
  /** The one visible element's hit test, as `visual/text-spacing-control-lost` measures it. */
  measure?: TargetMeasure;
}

/** The hit test of one element at its centre, after scrolling the window (only) to it. */
export interface TargetMeasure {
  /** Its centre is inside the window after the window was scrolled to it. */
  inView: boolean;
  /** Its centre is outside an ancestor that hides its overflow (`hidden`, `clip`). */
  clipped: boolean;
  /** Its centre is outside an ancestor people can scroll (`auto`, `scroll`): still reachable. */
  scrolls: boolean;
  /**
   * What `elementFromPoint` found at its centre: the element itself, a descendant or (a checkbox or
   * radio) its label (`self`); an ancestor that takes the point (`through`); nothing (`none`); or
   * another element drawn over it (`other`).
   */
  hit: 'self' | 'through' | 'none' | 'other';
  /** The selector of the element drawn over it, for `other`. */
  coveredBy?: string;
}

/** The element a control replay's step acts on: selector, role and name (page text, cut short). */
export interface StepTargetIdentity {
  selector: string;
  role?: string;
  name?: string;
}

/** Steps that act on an element their target names (a click, typing, a choice, a key on it). */
export function actsOnTarget(step: FlowStep): boolean {
  switch (step.do) {
    case 'click':
    case 'type':
    case 'select':
    case 'check':
      return true;
    case 'press':
      return step.target !== undefined;
    default:
      return false;
  }
}

/** `waitFor` steps that wait for an element or text to show (not for an address). */
export function waitsToShow(step: FlowStep): boolean {
  return step.do === 'waitFor' && (step.target !== undefined || step.text !== undefined);
}

/**
 * Why the spacing replay couldn't use the step's target, from what was measured where it failed,
 * or undefined when the measurement doesn't show a blocked target (nothing found, several found,
 * the target usable after all, or a step without a target): then there is no finding. Pure.
 *
 * - A step that acts on its target: exactly one visible match that is clipped by a box hiding its
 *   overflow (`clipped`), outside the window even after scrolling it (`out-of-view`), or under
 *   another element at its centre (`covered`); or no visible match and exactly one hidden one
 *   (`hidden`). A target outside a box people can scroll, or hit at its centre, is not blocked.
 * - A wait for a target or text: at least one match and none visible (`never-visible`).
 */
export function blockedReason(
  step: FlowStep,
  state: StepTargetState | undefined,
): { reason: BlockedReason; coveredBy?: string } | undefined {
  if (!state) return undefined;
  if (waitsToShow(step)) {
    return state.found >= 1 && state.visible === 0 ? { reason: 'never-visible' } : undefined;
  }
  if (!actsOnTarget(step)) return undefined;
  if (state.visible === 0) return state.found === 1 ? { reason: 'hidden' } : undefined;
  if (state.visible !== 1 || !state.measure) return undefined;
  const m = state.measure;
  if (m.clipped) return { reason: 'clipped' };
  if (m.scrolls) return undefined;
  if (!m.inView) return { reason: 'out-of-view' };
  if (m.hit === 'other') {
    return { reason: 'covered', ...(m.coveredBy ? { coveredBy: m.coveredBy } : {}) };
  }
  return undefined;
}

/**
 * The step as people read it, with placeholders only: a `type` step that types literal text shows
 * `(typed text)` instead of the text, so the evidence never holds a typed value. Pure.
 */
export function stepEvidenceText(step: FlowStep): string {
  if (step.do !== 'type') return describeFlowStep(step);
  const parsed = parseFlowValue(step.value);
  const value = parsed.ok && parsed.value.kind !== 'literal' ? step.value : '(typed text)';
  return `type into ${describeFlowTarget(step.target)}: ${value}`;
}

/** The first `scan` step after step `index` (from 0): the one the journey was heading to. Pure. */
export function nextScanStep(
  flow: Pick<Flow, 'steps'>,
  index: number,
): Extract<FlowStep, { do: 'scan' }> | undefined {
  for (let i = index + 1; i < flow.steps.length; i++) {
    const step = flow.steps[i];
    if (step?.do === 'scan') return step;
  }
  return undefined;
}

/**
 * The finding's page state: `<flow id>/<label of the next scan step>>text-spacing#step-<n>`, with
 * `n` the failed step's number from 1. Stable while the flow keeps its id, labels and step order.
 * Pure.
 */
export function stepBlockedState(flow: Pick<Flow, 'id' | 'steps'>, index: number): string {
  const next = nextScanStep(flow, index);
  const base = next ? flowState(flow, next) : flow.id;
  return `${base}>text-spacing#step-${index + 1}`;
}

const REASON_TEXT: Record<BlockedReason, (selector: string, coveredBy?: string) => string> = {
  covered: (sel, by) => `${sel} is covered by ${by ?? 'other content'}, so clicks land on that`,
  'out-of-view': (sel) => `${sel} is outside the window and scrolling doesn't bring it into view`,
  hidden: (sel) => `${sel} is no longer shown`,
  clipped: (sel) => `${sel} is pushed outside a box that hides its overflow`,
  'never-visible': (sel) => `${sel}, which the step waits for, never shows`,
};

/** The finding for a step that fails only with the spacing (Amendment 6). Pure. */
export function stepBlockedFinding(input: {
  flow: Pick<Flow, 'id' | 'steps'>;
  /** The failed step's number from 0. */
  index: number;
  /** The address where the step failed on the spacing replay. */
  url: string;
  viewport: string;
  /** The step's element as the control replay found it. */
  target: StepTargetIdentity;
  blocked: { reason: BlockedReason; coveredBy?: string };
}): Finding {
  const { flow, index, target, blocked } = input;
  const step = flow.steps[index];
  const action = step ? stepEvidenceText(step) : `step ${index + 1}`;
  const what = REASON_TEXT[blocked.reason](target.selector, blocked.coveredBy);
  return createFinding({
    ruleId: textSpacingStepBlockedRule.id,
    wcag: textSpacingStepBlockedRule.wcag,
    tier: 'likely',
    // The control replay rules out a stale flow, not every cause (timing, server state).
    confidence: 0.7,
    engine: RUNNER_ENGINE,
    page: { url: input.url, state: stepBlockedState(flow, index), viewport: input.viewport },
    target: {
      selector: target.selector,
      ...(target.role ? { role: target.role } : {}),
      ...(target.name ? { name: target.name } : {}),
    },
    message: `With WCAG text spacing applied, step ${index + 1} of the recorded flow "${flow.id}" (${action}) fails: ${what}. The same step works without the spacing. People who use a text spacing style sheet or extension can't finish this journey.`,
    fix: textSpacingStepBlockedRule.fix,
    evidence: {
      data: {
        flow: flow.id,
        step: index + 1,
        action,
        reason: blocked.reason,
        ...(blocked.reason === 'covered' && blocked.coveredBy
          ? { coveredBy: blocked.coveredBy }
          : {}),
      },
    },
  });
}

/** What the check asks of the step it runs at: journey replays within its allowance. */
export interface JourneyGate {
  /**
   * One journey replay, counted toward the step's limit and budget; `'refused'` when the check's
   * allowance or the step's replays are used up, undefined when the replay couldn't be used.
   */
  replay(input: JourneyReplayInput): Promise<JourneyReplay | 'refused' | undefined>;
  /** Closes a replay's browser context. */
  release(page: Page): Promise<void>;
  /**
   * Runs one page read within the step's replay budget: `work` gets the milliseconds left, and
   * its result is dropped (undefined) once they run out, the step is closed or the read fails.
   * Every read the check makes goes through here, so no read outlasts the step's budget.
   */
  read<T>(work: (leftMs: number) => Promise<T | undefined>): Promise<T | undefined>;
}

/** The page reads the check makes (`text-spacing-journey-page.ts`; fakes in unit tests). */
export interface JourneyPageReads {
  /** The step's target on the spacing replay's page where the step failed. Read-only. */
  measure(page: Page, step: FlowStep): Promise<StepTargetState | undefined>;
  /**
   * The element the control replay's step acts on (before it acts) or waited for (after the
   * wait): exactly one visible match, or undefined. Read-only; it may wait up to `waitMs` for the
   * element to show.
   */
  identify(page: Page, step: FlowStep, waitMs: number): Promise<StepTargetIdentity | undefined>;
}

export type JourneyOutcome =
  /** The check got no replay: listed in `enginesNotRun` and `incomplete`. */
  | { kind: 'not-run' }
  /** The journey completed with the spacing on: nothing lost on the way. */
  | { kind: 'clear' }
  /**
   * Checked with no result for a step (`incomplete`), or out of replays for the control (`cap`):
   * the rule is reported in `incompletePages`.
   */
  | { kind: 'incomplete'; reason: 'incomplete' | 'cap' }
  | { kind: 'finding'; finding: Finding };

const withoutHash = (url: string): string => url.split('#')[0] ?? url;

/** Longest the control replay waits for the step's element to show before reading it. */
const IDENTIFY_WAIT_MS = 10_000;

export interface TextSpacingJourneyInput {
  flow: Flow;
  /** The `scan` step the check runs at (from 0): the journey is replayed up to it. */
  scanIndex: number;
  viewport: string;
  gate: JourneyGate;
  reads: JourneyPageReads;
  /** The spacing style sheet; engine-visual's `TEXT_SPACING_CSS` by default. */
  style?: string;
  /**
   * The elements the live run's clicks landed on, by step number from 0 (`onClickLeaf`). Both
   * replays must click those same elements, so the spacing can't move a click onto another
   * element inside the target. Required, so a replay can't silently click as the live run does;
   * a caller with no leaves passes an empty map, and every click then declines (`leaf`), so the
   * step is not checked.
   */
  clickLeaves: ReadonlyMap<number, ClickLeaf | null>;
}

/**
 * Runs the check at one `scan` step (see the module comment). Nothing is pressed or typed except
 * by the journey replays themselves; the reads only look at the page (and scroll the window to the
 * target, as a person would). Every replay is released before this returns.
 */
export async function runTextSpacingJourney(
  input: TextSpacingJourneyInput,
): Promise<JourneyOutcome> {
  const { flow, gate, reads } = input;
  const incomplete: JourneyOutcome = { kind: 'incomplete', reason: 'incomplete' };
  const leaves = { clickLeaves: input.clickLeaves };
  const spaced = await gate.replay({
    steps: input.scanIndex,
    style: input.style ?? TEXT_SPACING_CSS,
    ...leaves,
  });
  if (spaced === 'refused') return { kind: 'not-run' };
  if (!spaced) return incomplete;
  /** What stopped the spacing replay, read where it failed; the replay is closed right after. */
  const readFailure = async (
    replay: JourneyReplay,
  ): Promise<
    { index: number; step: FlowStep; url: string; state?: StepTargetState } | undefined
  > => {
    try {
      if (replay.completed) return undefined;
      const step = flow.steps[replay.step];
      if (!step || replay.step >= input.scanIndex) return undefined;
      if (!actsOnTarget(step) && !waitsToShow(step)) return undefined;
      const url = replay.page.url();
      const state = await gate.read(() => reads.measure(replay.page, step));
      return { index: replay.step, step, url, ...(state ? { state } : {}) };
    } finally {
      await gate.release(replay.page);
    }
  };
  if (spaced.completed) {
    await gate.release(spaced.page);
    return { kind: 'clear' };
  }
  // The click check declined to click (another control, a shadow tree, a hover change, not the
  // live run's element, nothing it could check): that says nothing about whether the spacing
  // blocks the step, so the step isn't checked (the reason is in the step's replay failures).
  // Only `outside`, a point on something drawn over the target, goes on to the measurement, which
  // decides on its own whether the target is covered, clipped, out of view or hidden.
  if (spaced.declined !== undefined && spaced.declined !== 'outside') {
    await gate.release(spaced.page);
    return incomplete;
  }
  const failure = await readFailure(spaced);
  if (!failure) return incomplete;
  const { index, step: failedStep, url: spacedUrl } = failure;
  const blocked = blockedReason(failedStep, failure.state);
  if (!blocked) return incomplete;

  // The control: the same journey without the spacing, up to and including the failed step.
  // What the control replay found at the step (read in `beforeStep`, before the step acts).
  const seen: { url?: string; identity?: StepTargetIdentity } = {};
  const control = await gate.replay({
    steps: index + 1,
    ...leaves,
    beforeStep: async (page, _step, i) => {
      if (i !== index) return;
      seen.url = page.url();
      if (actsOnTarget(failedStep)) {
        // Cut to the step's budget: the replay's own deadline check ran before this hook.
        const found = await gate.read((left) =>
          reads.identify(page, failedStep, Math.min(IDENTIFY_WAIT_MS, left)),
        );
        if (found) seen.identity = found;
      }
    },
  });
  if (control === 'refused') return { kind: 'incomplete', reason: 'cap' };
  if (!control) return incomplete;
  try {
    if (!control.completed) return incomplete;
    if (waitsToShow(failedStep)) {
      const found = await gate.read(() => reads.identify(control.page, failedStep, 0));
      if (found) seen.identity = found;
    }
  } finally {
    await gate.release(control.page);
  }
  const identity = seen.identity;
  if (!identity || seen.url === undefined) return incomplete;
  // A different address means the journeys didn't reach the same step.
  if (withoutHash(seen.url) !== withoutHash(spacedUrl)) return incomplete;
  return {
    kind: 'finding',
    finding: stepBlockedFinding({
      flow,
      index,
      url: spacedUrl,
      viewport: input.viewport,
      target: identity,
      blocked,
    }),
  };
}
