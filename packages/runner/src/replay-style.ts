import type { OpenedPage } from '@clear-a11y/browser';

/** The id of the style element a replay's style sheet is put in. */
export const REPLAY_STYLE_ID = 'clear-a11y-replay-style';

/**
 * Runs in every document of a replay's browser context, before the page's own scripts (an init
 * script): adds `css` as a style sheet, and moves it to the end of `<head>` once the document is
 * parsed, so it comes after the page's own style sheets. When the script runs the document has no
 * root element yet, so the sheet goes in as soon as the parser adds `<html>` (a mutation observer,
 * before any frame is drawn): the page's first layout, and the first `ResizeObserver` callback,
 * already see the spacing. Without that, the sheet waited for `DOMContentLoaded`, and a busy
 * machine could draw a frame before it. A box whose size the spacing doesn't change gets no second
 * callback, so a page that re-renders on the spacing wouldn't, and the replay didn't test what the
 * flow's user sees. Self-contained: no imports, no closures over module scope. It only adds a
 * style element; it never reads or changes anything else on the page.
 *
 * The element is kept in this script's own variable, never looked up by its id: a page element
 * with the same id (an iframe, say) must not be moved in its place, leaving the spacing off. If
 * the page changed the element's text, a fresh one is made.
 */
export function installReplayStyle(input: { id: string; css: string }): void {
  let own: HTMLStyleElement | undefined;
  const place = (): void => {
    if (!own || own.textContent !== input.css) {
      own = document.createElement('style');
      own.id = input.id;
      own.textContent = input.css;
    }
    const parent = document.head ?? document.documentElement;
    if (parent) parent.appendChild(own);
  };
  if (document.documentElement || typeof MutationObserver !== 'function') place();
  else {
    const early = new MutationObserver(() => {
      if (!document.documentElement) return;
      early.disconnect();
      place();
    });
    early.observe(document, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', place, { once: true });
}

/**
 * Adds `css` to every document `context` loads from now on, frames included (Playwright's init
 * scripts). The runner's text spacing check calls it on a fresh replay's context before the
 * journey starts (ADR 0035, Amendment 6).
 */
export async function addReplayStyle(context: OpenedPage['context'], css: string): Promise<void> {
  await context.addInitScript(installReplayStyle, { id: REPLAY_STYLE_ID, css });
}
