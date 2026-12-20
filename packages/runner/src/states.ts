import type { Page, PageContext, StateMeta } from '@clear-a11y/browser';
import { loadLanguageSwitchPicker } from '@clear-a11y/engine-at';
import { discoverStates, type DiscoverHooks } from '@clear-a11y/engine-states';

export interface DiscoveredState {
  /** e.g. "dialog:open#settings-dialog". */
  id: string;
  meta: StateMeta;
  /** Human description for reports and logs. */
  label?: string;
  /** True when the replayed state really is open. States that fail verification are skipped. */
  verify?: (page: Page) => Promise<boolean>;
}

/** Finds the hidden states of a page (menus, dialogs, error states) that engines should also see. */
export type StateDiscoverer = (ctx: PageContext) => Promise<DiscoveredState[]>;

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
  return async (ctx) => {
    const hooks: DiscoverHooks = {};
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
    }));
  };
}

/** The default discoverer: engine-states' explorer, language switchers included. */
export const exploreStates: StateDiscoverer = createStateExplorer();
