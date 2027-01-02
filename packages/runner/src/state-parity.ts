import type { Engine, Page, PageContext } from '@clear-a11y/browser';
import {
  checkStateParity,
  ENGINE_NAME as KEYBOARD_ENGINE,
  parseKeyboardOptions,
  type PointerState,
  type PointerStep,
  type StateParityOptions,
  type StateParityResult,
} from '@clear-a11y/engine-keyboard';
import {
  discoverNestedStates,
  ENGINE_NAME as STATES_ENGINE,
  type NestedOptions,
  type NestedSeed,
  type StateAction,
} from '@clear-a11y/engine-states';
import type { DiscoveredState } from './states.js';

/** The rule this step reports (engine-keyboard's `keyboard/pointer-only-state`). */
export const STATE_PARITY_RULE_ID = 'keyboard/pointer-only-state';

/**
 * State kinds the keyboard should be able to open like the pointer did. Form states (reached by
 * submitting) and language switches (which follow links or pick options) are left out.
 */
export const PARITY_STATE_KINDS: readonly string[] = [
  'menu',
  'dialog',
  'accordion',
  'tab',
  'tooltip',
  'disclosure',
  'popover',
];

/** Longest the step may take on one page, in ms, whatever `timeoutMs` is. */
export const STATE_PARITY_MAX_MS = 20_000;

/** The step's time budget on one page: a quarter of `timeoutMs`, at most `STATE_PARITY_MAX_MS`. Pure. */
export const stateParityBudgetMs = (timeoutMs: number): number =>
  Math.min(STATE_PARITY_MAX_MS, Math.floor(timeoutMs * 0.25));

/**
 * The pointer steps of a state's action, or null when any step isn't a click or a hover (focus
 * already is the keyboard's way in; a `<select>` option or a form submit isn't a pointer-only
 * action). Pure.
 */
export function pointerStepsOf(action: StateAction | undefined): PointerStep[] | null {
  if (!action) return null;
  const steps = action.type === 'sequence' ? action.steps : [action];
  const out: PointerStep[] = [];
  for (const step of steps) {
    if (step.type !== 'click' && step.type !== 'hover') return null;
    out.push({ action: step.type, selector: step.selector });
  }
  return out.length ? out : null;
}

/**
 * The discovered states the keyboard check takes: opened by clicks or hovers, of a kind in
 * `PARITY_STATE_KINDS`, with the explorer's check that they are open and the content they show.
 * Pure.
 */
export function pointerStatesOf(states: readonly DiscoveredState[]): PointerState[] {
  const out: PointerState[] = [];
  for (const s of states) {
    if (!PARITY_STATE_KINDS.includes(s.meta.kind)) continue;
    const steps = pointerStepsOf(s.action);
    const verify = s.verify;
    const content = s.meta.contentSelectors ?? [];
    if (!steps || !verify || !content.length) continue;
    out.push({
      id: s.id,
      kind: s.meta.kind,
      label: s.label ?? s.id,
      steps,
      content,
      verify,
    });
  }
  return out;
}

/**
 * The seeds engine-states looks inside for controls that open more (#193): the pointer states one
 * step deep, with their clicks and hovers. Pure.
 */
export function nestedSeedsOf(states: readonly PointerState[]): NestedSeed[] {
  return states.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    steps: s.steps.map((step) => ({ type: step.action, selector: step.selector })),
    content: [...s.content],
  }));
}

/**
 * How many states past the first step to look for: `maxStateParityPaths`, and no more than the
 * room `maxStateParityChecks` leaves after the one-step states, so they never cause its cap. `0`
 * when `maxStateParityDepth` is 1. Pure.
 */
export function nestedRoom(
  options: {
    maxStateParityChecks: number;
    maxStateParityPaths: number;
    maxStateParityDepth: number;
  },
  oneStep: number,
): number {
  if (options.maxStateParityDepth < 2) return 0;
  return Math.max(0, Math.min(options.maxStateParityPaths, options.maxStateParityChecks - oneStep));
}

/**
 * Keyboard parity of one page view (#193): "N of M mouse-reachable states reached by keyboard".
 * Structured data on the runner's page scan result (`PageScanResult.keyboardParity`), for the
 * benchmark and, later, the reports. Not part of core's `ScanResult`.
 */
export interface PageKeyboardParity {
  url: string;
  viewport: string;
  /** Always `default`: the check runs in a page's default state only. */
  state: string;
  /**
   * M: states the pointer opened (menus, dialogs, accordions, tab panels, tooltips, disclosures,
   * popovers), one step deep or through others, that the check was given.
   */
  mouseReachable: number;
  /** Of those, the ones checked within `keyboard.maxStateParityChecks` and the time budget. */
  checked: number;
  /** N: of those checked, the ones the keyboard opened too (or that were already showing). */
  reached: number;
  /** Of those checked, the ones only the pointer opened (findings). */
  pointerOnly: number;
  /** Of those checked, the ones the check couldn't judge (widget contracts, unsafe keys, ...). */
  unjudged: number;
  /** The same counts for the states reached through others (paths of two steps or more). */
  multiStep: { mouseReachable: number; checked: number; reached: number; pointerOnly: number };
  /** Longest path, in pointer steps, among `mouseReachable`. */
  maxDepth: number;
  /**
   * False when states went unchecked (the cap or the time budget) or the search for states past
   * the first step ran out of time: then N and M undercount.
   */
  complete: boolean;
}

/** Builds the page's parity metric from what was checked. Pure. */
export function parityMetric(input: {
  url: string;
  viewport: string;
  states: readonly PointerState[];
  result: Pick<StateParityResult, 'tally' | 'outcomes'>;
  searchCut: boolean;
}): PageKeyboardParity {
  const { states, result } = input;
  const deep = states.filter((s) => s.steps.length > 1);
  const deepIds = new Set(deep.map((s) => s.id));
  const outcomes = result.outcomes ?? [];
  const deepOutcomes = outcomes.filter((o) => deepIds.has(o.state) || o.steps > 1);
  const count = (o: string) => deepOutcomes.filter((x) => x.outcome === o).length;
  return {
    url: input.url,
    viewport: input.viewport,
    state: 'default',
    mouseReachable: states.length,
    checked: result.tally.checked,
    reached: result.tally.reached,
    pointerOnly: result.tally.pointerOnly,
    unjudged: result.tally.unjudged,
    multiStep: {
      mouseReachable: deep.length,
      checked: deepOutcomes.length,
      reached: count('reached'),
      pointerOnly: count('pointer-only'),
    },
    maxDepth: states.reduce((m, s) => Math.max(m, s.steps.length), 0),
    complete: !input.searchCut && result.tally.checked === states.length,
  };
}

/** The keyboard half and engine-states' search for deeper states, injectable for tests. */
export interface StateParityDeps {
  check(
    ctx: PageContext,
    states: readonly PointerState[],
    options: StateParityOptions,
  ): Promise<StateParityResult>;
  /**
   * Looks inside the one-step states for controls that open more (engine-states'
   * `discoverNestedStates`) and returns them as discovered states with their whole path. Leaves
   * `ctx.page` as a fresh load. Without it only one-step states are checked.
   */
  deepen?(
    ctx: PageContext,
    seeds: readonly NestedSeed[],
    options: NestedOptions,
  ): Promise<{ states: DiscoveredState[]; cut: boolean }>;
}

/** engine-states' nested search, mapped to the runner's state contract like `createStateExplorer`. */
async function deepenWithExplorer(
  ctx: PageContext,
  seeds: readonly NestedSeed[],
  options: NestedOptions,
): Promise<{ states: DiscoveredState[]; cut: boolean }> {
  const found = await discoverNestedStates(ctx, seeds, options);
  return {
    cut: found.cut,
    states: found.states.map((d) => ({
      id: d.id,
      label: d.label,
      meta: {
        kind: d.kind,
        triggerSelector: d.trigger,
        ...(d.content.length ? { contentSelectors: d.content } : {}),
        replay: (page: Page) => d.open(page),
      },
      verify: (page: Page) => d.verify(page),
      action: d.action,
    })),
  };
}

const defaultDeps: StateParityDeps = { check: checkStateParity, deepen: deepenWithExplorer };

/**
 * Keyboard parity across the state graph (2.1.1, #193). engine-states' explorer opens menus,
 * dialogs, panels and tooltips with the pointer; engine-keyboard tries to open each of them again
 * with keys only, from a fresh load (engines never import each other, so the runner joins them).
 * A state only the pointer opens is a `keyboard/pointer-only-state` finding with both paths as
 * evidence.
 *
 * Paths several steps deep, such as a menu inside a tab panel: before the check, engine-states
 * looks inside the one-step states for controls that open more (`deepen`), up to
 * `keyboard.maxStateParityDepth` steps and `nestedRoom` new states, within half the step's
 * budget. engine-keyboard then replays each path step by step with keys only.
 *
 * Returns the step for one page view, run like a mutating engine in the default state on a fresh
 * page, or undefined when the page has no state opened by the pointer (most pages). At most
 * `keyboard.maxStateParityChecks` states are checked (more are reported as a cap for the rule),
 * within `stateParityBudgetMs`. Its findings, errors and incomplete reports are engine-keyboard's.
 * `onParity` gets the page's "N of M" metric (`parityMetric`), which is also logged.
 */
export function createStateParityCheck(
  states: readonly DiscoveredState[],
  deps: StateParityDeps = defaultDeps,
  onParity?: (parity: PageKeyboardParity) => void,
): Engine | undefined {
  const pointer = pointerStatesOf(states);
  if (!pointer.length) return undefined;
  return {
    name: KEYBOARD_ENGINE,
    mutatesPage: true,
    async run(ctx) {
      const options = parseKeyboardOptions(ctx.config.keyboard);
      const maxStates = options.maxStateParityChecks;
      if (maxStates === 0) return [];
      const budgetMs = stateParityBudgetMs(ctx.config.timeoutMs);
      let all = pointer;
      let searchCut = false;
      const room = nestedRoom(options, pointer.length);
      if (room > 0 && deps.deepen) {
        const found = await deps
          .deepen(ctx, nestedSeedsOf(pointer), {
            maxDepth: options.maxStateParityDepth,
            maxPaths: room,
            budgetMs: Math.floor(budgetMs / 2),
          })
          .catch(() => undefined);
        if (!found) {
          // The search failed: states past the first step went unchecked, so their findings
          // mustn't look fixed.
          searchCut = true;
          ctx.reportIncomplete?.('incomplete', { ruleId: STATE_PARITY_RULE_ID });
        } else {
          if (found.cut) {
            searchCut = true;
            ctx.reportIncomplete?.('time-budget', { ruleId: STATE_PARITY_RULE_ID });
          }
          const seen = new Set(pointer.map((p) => p.id));
          const deeper = pointerStatesOf(found.states)
            .filter((p) => p.steps.length > 1 && !seen.has(p.id))
            .slice(0, room);
          all = [...pointer, ...deeper];
        }
      }
      const result = await deps.check(ctx, all, { maxStates, budgetMs });
      const parity = parityMetric({
        url: ctx.url,
        viewport: ctx.viewport.name,
        states: all,
        result,
        searchCut,
      });
      ctx.log.info('keyboard parity: pointer-opened states the keyboard reached', {
        url: ctx.url,
        viewport: ctx.viewport.name,
        reached: result.tally.reached,
        checked: result.tally.checked,
        pointerOnly: result.tally.pointerOnly,
        unjudged: result.tally.unjudged,
        mouseReachable: parity.mouseReachable,
        multiStep: parity.multiStep.mouseReachable,
      });
      onParity?.(parity);
      return result.findings;
    },
  };
}

/** The step runs when the scan has both halves: the states and keyboard engines. */
export function stateParityCheckEnabled(
  engines: readonly Engine[],
  statesEnabled: boolean,
): boolean {
  return (
    statesEnabled &&
    engines.some((e) => e.name === KEYBOARD_ENGINE) &&
    engines.some((e) => e.name === STATES_ENGINE)
  );
}
