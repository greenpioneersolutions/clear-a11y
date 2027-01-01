import { createPageContext, gotoAndSettle, VIEWPORTS, type Page } from '@clear-a11y/browser';
import { colorSchemeOfState, type ClearA11yConfig, type Viewport } from '@clear-a11y/core';
import { exploreStates, type DiscoveredState } from '@clear-a11y/runner';

/** Resolves a finding's viewport name ("desktop", "mobile", "reflow", "1024x768"). */
export function viewportFor(name: string): Viewport {
  const known = (VIEWPORTS as Record<string, Viewport>)[name];
  if (known) return known;
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(name);
  if (m) return { name, width: Number(m[1]), height: Number(m[2]) };
  return VIEWPORTS.desktop;
}

export interface RestoreInput {
  url: string;
  state: string;
  viewport: Viewport;
}

/** `note` explains to the tester why the state could not be restored. */
export type RestoreResult = { ok: true } | { ok: false; note: string };

/** Opens a finding's state (menu, dialog, form errors) on a page already loaded at its URL. */
export type StateRestorer = (page: Page, input: RestoreInput) => Promise<RestoreResult>;

/**
 * The default restorer: re-discovers the page's states with the states engine (the same explorer
 * the scan used, so ids match), reloads the page, then replays the matching state and verifies it.
 * Discovery runs once per page and viewport. A finding of the dark colour-scheme pass
 * (`color-scheme:dark`, #504) is shown with the dark scheme emulated on the page, and the next
 * finding in another state goes back to light.
 */
export function createStateRestorer(config: ClearA11yConfig): StateRestorer {
  const cache = new Map<string, DiscoveredState[]>();
  let dark = false;
  return async (page, input) => {
    const scheme = colorSchemeOfState(input.state);
    if (scheme === 'dark' || dark) {
      await page.emulateMedia({ colorScheme: scheme });
      dark = scheme === 'dark';
    }
    if (input.state === 'default' || scheme === 'dark') return { ok: true };
    const key = `${input.url}|${input.viewport.name}`;
    let states = cache.get(key);
    if (!states) {
      try {
        states = await exploreStates(
          createPageContext({ page, url: input.url, viewport: input.viewport, config }),
        );
      } catch (err) {
        states = [];
        await gotoAndSettle(page, input.url, config.timeoutMs).catch(() => undefined);
        return {
          ok: false,
          note: `Could not open the "${input.state}" state (${(err as Error).message}). Open it yourself, then judge.`,
        };
      } finally {
        cache.set(key, states ?? []);
      }
      await gotoAndSettle(page, input.url, config.timeoutMs);
    }
    const state = states.find((s) => s.id === input.state);
    if (!state?.meta.replay) {
      return {
        ok: false,
        note: `The "${input.state}" state was not found on the page again. Open it yourself (for example open the menu or dialog), then judge.`,
      };
    }
    try {
      await state.meta.replay(page);
      if (state.verify && !(await state.verify(page))) throw new Error('it did not open');
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        note: `Could not reopen the "${state.label ?? input.state}" state (${(err as Error).message}). Open it yourself, then judge.`,
      };
    }
  };
}
