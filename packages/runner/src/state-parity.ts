import type { Engine, PageContext } from '@clear-a11y/browser';
import {
  checkStateParity,
  ENGINE_NAME as KEYBOARD_ENGINE,
  parseKeyboardOptions,
  type PointerState,
  type PointerStep,
  type StateParityOptions,
  type StateParityResult,
} from '@clear-a11y/engine-keyboard';
import { ENGINE_NAME as STATES_ENGINE, type StateAction } from '@clear-a11y/engine-states';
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

/** The keyboard half, injectable for tests. */
export interface StateParityDeps {
  check(
    ctx: PageContext,
    states: readonly PointerState[],
    options: StateParityOptions,
  ): Promise<StateParityResult>;
}

const defaultDeps: StateParityDeps = { check: checkStateParity };

/**
 * Keyboard parity across the state graph (2.1.1, #193). engine-states' explorer opens menus,
 * dialogs, panels and tooltips with the pointer; engine-keyboard tries to open each of them again
 * with keys only, from a fresh load (engines never import each other, so the runner joins them).
 * A state only the pointer opens is a `keyboard/pointer-only-state` finding with both paths as
 * evidence, and the page's "N of M" line is logged.
 *
 * Returns the step for one page view, run like a mutating engine in the default state on a fresh
 * page, or undefined when the page has no state opened by the pointer (most pages). At most
 * `keyboard.maxStateParityChecks` states are checked (more are reported as a cap for the rule),
 * within `stateParityBudgetMs`. Its findings, errors and incomplete reports are engine-keyboard's.
 */
export function createStateParityCheck(
  states: readonly DiscoveredState[],
  deps: StateParityDeps = defaultDeps,
): Engine | undefined {
  const pointer = pointerStatesOf(states);
  if (!pointer.length) return undefined;
  return {
    name: KEYBOARD_ENGINE,
    mutatesPage: true,
    async run(ctx) {
      const maxStates = parseKeyboardOptions(ctx.config.keyboard).maxStateParityChecks;
      if (maxStates === 0) return [];
      const { findings, tally } = await deps.check(ctx, pointer, {
        maxStates,
        budgetMs: stateParityBudgetMs(ctx.config.timeoutMs),
      });
      ctx.log.info('keyboard parity: pointer-opened states the keyboard reached', {
        url: ctx.url,
        viewport: ctx.viewport.name,
        reached: tally.reached,
        checked: tally.checked,
        pointerOnly: tally.pointerOnly,
        unjudged: tally.unjudged,
      });
      return findings;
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
