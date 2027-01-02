import {
  isSameDocument,
  retryInterruptedNavigation,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import {
  detectWindowOpenedOnLoad,
  windowOpenedOnLoadRule,
  type WindowOpenedOnLoadInput,
} from '../rules/window-opened-on-load.js';
import type { Draft } from './engine.js';

/**
 * F52 (SC 3.2.1, #231): windows a page opens by itself while it loads.
 *
 * The page is loaded once more with a recorder installed before its own scripts
 * (`page.addInitScript`): in the top document `window.open()` is logged and answered with `null`,
 * so no window opens and no request is sent for it. Windows that open another way (a
 * `target="_blank"` link or form a script clicks or submits, or `window.open()` in a frame) are
 * seen through Playwright's `popup` event and closed at once. Whatever the page asks for from
 * navigation until `LOAD_SETTLE_MS` after the `load` event counts: the user has done nothing yet.
 * Cookie banners and other in-page overlays are not windows and are left to 2.4.3 and 4.1.2.
 */

/** Wait after the `load` event, for windows a load-time timer opens. */
const LOAD_SETTLE_MS = 750;
/** Most `window.open()` calls kept. */
const MAX_OPENED = 20;

declare global {
  interface Window {
    __ca11yLoadWindows?: string[];
  }
}

/** Installed with `addInitScript`: runs before the page's own scripts. Self-contained. */
export function installLoadWindowRecorder(max: number): void {
  if (window !== window.top) return; // frames: the popup event sees what they open
  const opened: string[] = [];
  Object.defineProperty(window, '__ca11yLoadWindows', { value: opened, configurable: true });
  const recorder = function (url?: string | URL): WindowProxy | null {
    if (opened.length < max) opened.push(url === undefined ? '' : String(url));
    return null;
  };
  // Marked as a check's stub, so a later check on this document may replace it (#583).
  Object.defineProperty(recorder, '__ca11yOpenStub', { value: true });
  window.open = recorder;
}

function readLoadWindows(): string[] {
  return (window.__ca11yLoadWindows ?? []).slice();
}

/** Loads `url` with the recorder and returns what the page asked for. Null when the load failed. */
export async function recordLoadWindows(
  page: Page,
  url: string,
  timeoutMs: number,
): Promise<WindowOpenedOnLoadInput | null> {
  const popups: string[] = [];
  const onPopup = (popup: Page) => {
    popups.push(popup.url());
    void popup.close().catch(() => undefined);
  };
  page.on('popup', onPopup);
  let script: { dispose(): Promise<void> } | null = null;
  try {
    script = await page.addInitScript(installLoadWindowRecorder, MAX_OPENED);
    // A change of only the #hash would not load the page again. Tried again when the page's own
    // navigation (still in flight from an earlier check) interrupts it.
    await retryInterruptedNavigation(page, timeoutMs, async () => {
      if (isSameDocument(page.url(), url)) await page.goto('about:blank', { timeout: timeoutMs });
      await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    });
    await page.waitForTimeout(LOAD_SETTLE_MS);
    const opened = await page.evaluate(readLoadWindows);
    return { opened, popups: popups.slice() };
  } catch {
    return null;
  } finally {
    await script?.dispose().catch(() => undefined);
    page.off('popup', onPopup);
  }
}

/**
 * Runs the F52 check on `ctx.url` within `budgetMs` and returns the finding to add, if any. A
 * load that fails is reported as `incomplete` for the rule. On a recorded flow's step
 * (`ctx.flowStep`) the page can't be loaded again by its address, and a replay of the flow
 * (`ctx.restore`) loads every page before the step too, so what the step's own load opened can't
 * be told apart: the check is skipped and reported as `incomplete` (ADR 0035, section 4).
 */
export async function checkWindowsOnLoad(ctx: PageContext, budgetMs: number): Promise<Draft[]> {
  if (ctx.flowStep) {
    ctx.reportIncomplete?.('incomplete', { ruleId: windowOpenedOnLoadRule.id });
    return [];
  }
  const input = await recordLoadWindows(ctx.page, ctx.url, Math.max(1_000, budgetMs));
  if (!input) {
    ctx.reportIncomplete?.('incomplete', { ruleId: windowOpenedOnLoadRule.id });
    return [];
  }
  const result = detectWindowOpenedOnLoad(input);
  if (!result) return [];
  const list = result.windows.join(', ');
  return [
    {
      rule: windowOpenedOnLoadRule,
      selector: 'html',
      confidence: 0.8,
      message: `As soon as the page loads, it asks to open ${result.windows.length === 1 ? 'a new window' : `${result.windows.length} new windows`} (${list}) before the user has done anything. Screen reader and screen magnifier users may not notice that a new window took over, and the Back button no longer brings them back.`,
      evidence: {
        data: {
          failure: 'F52',
          windows: result.windows,
          via: result.via,
          // The recorder answered window.open() with null: nothing was really shown.
          blocked: result.via.includes('window.open'),
        },
      },
    },
  ];
}
