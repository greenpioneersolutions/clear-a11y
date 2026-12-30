import {
  deadlineIn,
  isOwnPageState,
  timeLeftMs,
  type Engine,
  type PageContext,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  checkHoverLinks,
  ENGINE_NAME as KEYBOARD_ENGINE,
  type HoverLinkMenu,
} from '@clear-a11y/engine-keyboard';
import {
  discoverHoverMenus,
  hasHoverMenuTriggers,
  ENGINE_NAME as STATES_ENGINE,
} from '@clear-a11y/engine-states';
import { withTimeout } from './timeout.js';

/** The rule this step reports (engine-keyboard's `keyboard/hover-link-unreachable`). */
export const HOVER_LINK_RULE_ID = 'keyboard/hover-link-unreachable';

/** Longest the step may take on one page, in ms, whatever `timeoutMs` is. */
export const HOVER_STEP_MAX_MS = 20_000;
/** Longest a pre-check may take; one that runs over keeps its step. */
const PRECHECK_MAX_MS = 5_000;
/** Share of the step's budget hovering may use; the keyboard half gets the rest. */
const DISCOVERY_SHARE = 0.4;

/** The step's time budget on one page: a quarter of `timeoutMs`, at most `HOVER_STEP_MAX_MS`. Pure. */
export const hoverStepBudgetMs = (timeoutMs: number): number =>
  Math.min(HOVER_STEP_MAX_MS, Math.floor(timeoutMs * 0.25));

/** The halves, injectable for tests. */
export interface HoverLinkCheckDeps {
  /**
   * Read-only, on the page the runner already loaded: does the page have anything to hover?
   * When it doesn't (most pages), the runner skips the step without loading the page again.
   */
  precheck(ctx: PageContext): Promise<boolean>;
  /** Hovers the page's triggers and returns the links each one showed (engine-states). */
  discover(
    ctx: PageContext,
    budgetMs: number,
  ): Promise<{ menus: HoverLinkMenu[]; cut: boolean; capped?: boolean }>;
  /** Tries to reach those links from the keyboard and reports the ones it can't (engine-keyboard). */
  check(ctx: PageContext, menus: readonly HoverLinkMenu[], budgetMs: number): Promise<Finding[]>;
}

const defaultDeps: HoverLinkCheckDeps = {
  precheck: (ctx) => hasHoverMenuTriggers(ctx),
  discover: (ctx, budgetMs) => discoverHoverMenus(ctx, { budgetMs }),
  check: (ctx, menus, budgetMs) => checkHoverLinks(ctx, menus, { budgetMs }),
};

/** A step that joins two engines, run by the runner on a fresh page when `worthRunning` says so. */
export interface CrossEngineStep extends Engine {
  /** Read-only test on the already loaded page; false skips the step and its page load. */
  worthRunning(ctx: PageContext): Promise<boolean>;
  /**
   * The step's name in a flow step's `enginesNotRun` (`hover-links`), for steps that declare
   * `runsOnFlowSteps` (ADR 0035, Amendment 2): their `name` is the engine their findings name.
   */
  flowName?: string;
  /**
   * The rules the step reports: a flow step where it got no replay, or ran out of its share,
   * lists them in `incompletePages` under the step's `name`.
   */
  ruleIds?: readonly string[];
}

/**
 * Links shown on hover that the keyboard can't reach (2.1.1, #131). Two engines each do half,
 * and engines never import each other, so the runner joins them: engine-states hovers the page's
 * triggers and records the links that appear, then engine-keyboard tries to reach each of those
 * links from its trigger with Tab, Enter, Space and the arrow keys, on the same fresh page.
 *
 * Runs as a mutating step in the default state only (hidden states are reached by clicking, not
 * hovering), and only on pages with a hover trigger. It has its own time budget
 * (`hoverStepBudgetMs`); when hovering or the keyboard half runs out of it, the rule is reported
 * incomplete for the page (ADR 0026). Its findings, errors and incomplete reports are
 * engine-keyboard's.
 */
export function createHoverLinkCheck(deps: HoverLinkCheckDeps = defaultDeps): CrossEngineStep {
  return {
    name: KEYBOARD_ENGINE,
    mutatesPage: true,
    // On a flow step it resets only through `ctx.restore` (ADR 0035, Amendment 2).
    runsOnFlowSteps: true,
    flowName: 'hover-links',
    ruleIds: [HOVER_LINK_RULE_ID],
    async worthRunning(ctx) {
      return isOwnPageState(ctx) && deps.precheck(ctx);
    },
    async run(ctx) {
      if (!isOwnPageState(ctx)) return [];
      const budget = hoverStepBudgetMs(ctx.config.timeoutMs);
      const deadline = deadlineIn(ctx, budget);
      const { menus, cut, capped } = await deps.discover(ctx, Math.floor(budget * DISCOVERY_SHARE));
      // Only this rule's findings can be missing when hovering ran out of time (ADR 0026).
      if (cut) ctx.reportIncomplete?.('time-budget', { ruleId: HOVER_LINK_RULE_ID });
      if (capped) {
        // A flow step left by a hover, with no replay left to bring it back (Amendment 2).
        ctx.reportIncomplete?.('cap', { ruleId: HOVER_LINK_RULE_ID });
        return [];
      }
      if (!menus.length) return [];
      // Waiting for a replay of a flow step isn't the step's own time (Amendment 2).
      const left = timeLeftMs(ctx, deadline);
      if (left <= 0) {
        if (!cut) ctx.reportIncomplete?.('time-budget', { ruleId: HOVER_LINK_RULE_ID });
        return [];
      }
      return deps.check(ctx, menus, left);
    },
  };
}

/**
 * The steps worth a fresh page load here, asked on the already loaded page in `ctx`. A pre-check
 * that fails or runs over keeps its step, so the step itself runs and reports what went wrong.
 */
export async function stepsWorthRunning(
  steps: readonly CrossEngineStep[],
  ctx: PageContext,
): Promise<CrossEngineStep[]> {
  const kept: CrossEngineStep[] = [];
  for (const step of steps) {
    const worth = await withTimeout(step.worthRunning(ctx), PRECHECK_MAX_MS, step.name).catch(
      () => true,
    );
    if (worth) kept.push(step);
  }
  return kept;
}

/** The step runs when the scan has both halves: the states and keyboard engines. */
export function hoverLinkCheckEnabled(engines: readonly Engine[], statesEnabled: boolean): boolean {
  return (
    statesEnabled &&
    engines.some((e) => e.name === KEYBOARD_ENGINE) &&
    engines.some((e) => e.name === STATES_ENGINE)
  );
}
