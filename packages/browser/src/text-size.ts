import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';

/** The browser's default text sizes, in px. */
export interface DefaultFontSizes {
  /** `font-size: medium` in the default (serif) family: what rem, em and % text grows from. */
  standard: number;
  /** `font-size: medium` in monospace. */
  fixed: number;
  /** Chromium's own form-control font size (`font: -webkit-small-control`); NaN in other browsers. */
  control: number;
}

export interface TextSizeOptions {
  /**
   * Waits after the text size changes, before the page is read again and `fn` runs.
   * Default: two animation frames.
   */
  settle?: (page: Page) => Promise<void>;
  /**
   * Called once the page shows the bigger default size. Return false to skip `fn` (the helper
   * then returns undefined), for example when the page's own text doesn't follow the setting.
   */
  accept?: () => Promise<boolean>;
}

/**
 * Runs in the page (pass it to `page.evaluate`): the browser's default text sizes. Self-contained,
 * so Playwright can serialize it.
 */
export function readDefaultFontSizes(): DefaultFontSizes {
  /** NaN when the browser drops the declaration (then the div would only inherit a size). */
  const read = (css: string): number => {
    const d = document.createElement('div');
    d.style.cssText = css;
    if (!d.style.fontSize && !d.style.font) return NaN;
    d.style.position = 'absolute';
    d.style.visibility = 'hidden';
    d.textContent = 'x';
    document.documentElement.appendChild(d);
    const size = parseFloat(getComputedStyle(d).fontSize);
    d.remove();
    return size;
  };
  return {
    standard: read('font-family:serif;font-size:medium'),
    fixed: read('font-family:monospace;font-size:medium'),
    control: read('font:-webkit-small-control'),
  };
}

/** Two animation frames: long enough for the page to lay out again after a setting change. */
const nextFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

/**
 * Runs `fn` with the browser's default text sizes multiplied by `factor`, like a person raising
 * the text size in Chromium's settings (CDP `Page.setFontSizes`). Text in rem, em, % or keywords
 * grows; text in px, pt or viewport units doesn't. `fn` receives the sizes from before the change.
 * Returns undefined, without running `fn`, when the setting can't be changed (no CDP, or the page
 * shows no change) or `options.accept` says no. The sizes are always put back afterwards.
 */
export async function withTextSize<T>(
  page: Page,
  factor: number,
  fn: (defaults: DefaultFontSizes) => Promise<T>,
  options: TextSizeOptions = {},
): Promise<T | undefined> {
  const settle = options.settle ?? nextFrames;
  const defaults = await page.evaluate(readDefaultFontSizes);
  let session: CDPSession;
  try {
    session = await getCdpSession(page);
  } catch {
    return undefined;
  }
  const set = (standard: number, fixed: number) =>
    session.send('Page.setFontSizes', {
      fontSizes: { standard: Math.round(standard), fixed: Math.round(fixed) },
    });
  try {
    try {
      await set(defaults.standard * factor, defaults.fixed * factor);
    } catch {
      return undefined;
    }
    await settle(page);
    const now = await page.evaluate(readDefaultFontSizes);
    if (now.standard < defaults.standard * factor - 0.5) return undefined;
    if (options.accept && !(await options.accept())) return undefined;
    return await fn(defaults);
  } finally {
    await set(defaults.standard, defaults.fixed).catch(() => undefined);
    await nextFrames(page).catch(() => undefined);
    await session.detach().catch(() => undefined);
  }
}
