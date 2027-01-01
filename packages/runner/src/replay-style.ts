import type { OpenedPage } from '@clear-a11y/browser';

/** The id of the style element a replay's style sheet is put in. */
export const REPLAY_STYLE_ID = 'clear-a11y-replay-style';

/**
 * Runs in every document of a replay's browser context, before the page's own scripts (an init
 * script): adds `css` as a style sheet, and moves it to the end of `<head>` once the document is
 * parsed, so it comes after the page's own style sheets. Self-contained: no imports, no closures.
 * It only adds a style element; it never reads or changes anything else on the page.
 */
export function installReplayStyle(input: { id: string; css: string }): void {
  const place = (): void => {
    let el = document.getElementById(input.id);
    if (!el) {
      el = document.createElement('style');
      el.id = input.id;
      el.textContent = input.css;
    }
    const parent = document.head ?? document.documentElement;
    if (parent) parent.appendChild(el);
  };
  place();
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
