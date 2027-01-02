import type { Page, PageContext, StateMeta } from '@clear-a11y/browser';
import { loadLanguageSwitchPicker } from '@clear-a11y/engine-at';
import { discoverStates, type DiscoverHooks, type StateAction } from '@clear-a11y/engine-states';

export interface DiscoveredState {
  /** e.g. "dialog:open#settings-dialog". */
  id: string;
  meta: StateMeta;
  /** Human description for reports and logs. */
  label?: string;
  /** True when the replayed state really is open. States that fail verification are skipped. */
  verify?: (page: Page) => Promise<boolean>;
  /**
   * How the explorer reached it from a fresh load (a click, a hover, a sequence of steps). The
   * keyboard parity check replays pointer actions with keys only (`state-parity.ts`, #193).
   */
  action?: StateAction;
}

/** What the runner adds when it explores a recorded flow's step (ADR 0035, Amendment 2). */
export interface FlowDiscoveryHooks {
  /**
   * Asked before each reset while exploring a flow step (each reset is a replay of the journey),
   * with the number of states kept so far: false keeps the replays left for scanning them, and
   * discovery stops and reports `cap`.
   */
  mayReset?: (statesKept: number) => boolean;
}

/**
 * Finds the hidden states of a page (menus, dialogs, error states) that engines should also see.
 * `runsOnFlowSteps` says it never loads `ctx.url` again on a flow step (it resets through
 * `ctx.restore`), so the runner may run it there (ADR 0035, Amendment 2).
 */
export type StateDiscoverer = ((
  ctx: PageContext,
  flow?: FlowDiscoveryHooks,
) => Promise<DiscoveredState[]>) & { runsOnFlowSteps?: boolean };

export const noStates: StateDiscoverer = async () => [];

export interface StateExplorerOptions {
  /**
   * Also try language switchers in menus and `<select>` pickers and record the first that rewrites
   * the page as a `language` state (#209). engine-at names the languages; engine-states opens
   * them (engines never import each other). Default true.
   */
  languageSwitches?: boolean;
}

/** engine-states' explorer, mapped to the runner's state contract. */
export function createStateExplorer(options: StateExplorerOptions = {}): StateDiscoverer {
  const explore: StateDiscoverer = async (ctx, flow) => {
    const hooks: DiscoverHooks = { ...(flow?.mayReset ? { mayReset: flow.mayReset } : {}) };
    if (options.languageSwitches !== false) {
      const picker = await loadLanguageSwitchPicker();
      if (picker) hooks.languageTarget = picker;
    }
    return (await discoverStates(ctx, {}, hooks)).map((d) => ({
      id: d.id,
      label: d.label,
      meta: {
        kind: d.kind,
        triggerSelector: d.trigger,
        ...(d.content.length ? { contentSelectors: d.content } : {}),
        ...(d.language ? { language: d.language } : {}),
        replay: (page: Page) => d.open(page),
      },
      verify: (page: Page) => d.verify(page),
      action: d.action,
    }));
  };
  // engine-states' explorer resets a flow step only through `ctx.restore` (`reloadPageView`).
  explore.runsOnFlowSteps = true;
  return explore;
}

/** The default discoverer: engine-states' explorer, language switchers included. */
export const exploreStates: StateDiscoverer = createStateExplorer();
