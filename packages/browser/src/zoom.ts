import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';

/** A window size in CSS px at 100% zoom. */
export interface WindowSize {
  width: number;
  height: number;
}

/** What `fn` gets while the page is zoomed. */
export interface ZoomState {
  /** The CSS viewport the page gets: the window divided by the zoom factor. */
  width: number;
  height: number;
  /** The window this is the zoomed layout of. */
  window: WindowSize;
  /** `devicePixelRatio` before the zoom, and while zoomed (before times the factor). */
  baseDeviceScaleFactor: number;
  deviceScaleFactor: number;
  /**
   * Puts the zoomed pixel ratio back if something reset it, and waits for the page to lay out
   * again. Call it after taking a screenshot: Chromium's full-page capture swaps in the page's
   * own device metrics while it captures.
   */
  refresh: () => Promise<void>;
}

export interface ZoomOptions {
  /** The window to zoom. Default: the page's viewport (`page.viewportSize()`). */
  window?: WindowSize;
  /**
   * Waits after the zoom changes, before the page is read again and `fn` runs.
   * Default: two animation frames.
   */
  settle?: (page: Page) => Promise<void>;
}

/** Runs in the page (pass it to `page.evaluate`): the device pixel ratio. */
export function readDevicePixelRatio(): number {
  return window.devicePixelRatio;
}

/** Two animation frames: long enough for the page to lay out again after a setting change. */
const nextFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

/** Ratios this close count as equal (Chromium keeps them as floats). */
const RATIO_TOLERANCE = 0.01;

/**
 * Runs `fn` with the page laid out the way browser zoom lays it out: the CSS viewport is the
 * window divided by `factor` (through Playwright, `page.setViewportSize`), and `devicePixelRatio`
 * is multiplied by `factor` (CDP `Emulation.setDeviceMetricsOverride` with `deviceScaleFactor`),
 * so `resolution` media queries, `srcset` and scripts that read the ratio see the zoom too
 * (https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio). Layout only: CSS
 * px measurements stay comparable with the unzoomed page, but screenshots taken inside `fn` have
 * `factor` times the pixels, so code that maps CSS px to screenshot pixels must not run there.
 *
 * Returns undefined, without running `fn`, when the page has no fixed viewport, there's no CDP
 * (not Chromium), or the page doesn't show the new ratio. The ratio and the viewport are always
 * put back afterwards. Desktop layouts only: the override sends `mobile: false`.
 */
export async function withZoom<T>(
  page: Page,
  factor: number,
  fn: (zoom: ZoomState) => Promise<T>,
  options: ZoomOptions = {},
): Promise<T | undefined> {
  const viewport = page.viewportSize();
  if (!viewport || !(factor > 0)) return undefined;
  const settle = options.settle ?? nextFrames;
  const win = options.window ?? viewport;
  const width = Math.round(win.width / factor);
  const height = Math.round(win.height / factor);
  const base = await page.evaluate(readDevicePixelRatio);
  const ratio = base * factor;
  let session: CDPSession;
  try {
    session = await getCdpSession(page);
  } catch {
    return undefined;
  }
  const apply = () =>
    session.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: ratio,
      mobile: false,
    });
  const shows = async () =>
    Math.abs((await page.evaluate(readDevicePixelRatio)) - ratio) < RATIO_TOLERANCE;
  let resized = false;
  try {
    // Playwright's own metrics get the zoomed size too, so a screenshot that swaps them in
    // keeps the layout, and putting the viewport back makes Playwright send its metrics again.
    await page.setViewportSize({ width, height });
    resized = true;
    try {
      await apply();
    } catch {
      return undefined;
    }
    await settle(page);
    if (!(await shows())) return undefined;
    const refresh = async () => {
      if (await shows()) return;
      await apply();
      await settle(page);
    };
    return await fn({
      width,
      height,
      window: { width: win.width, height: win.height },
      baseDeviceScaleFactor: base,
      deviceScaleFactor: ratio,
      refresh,
    });
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride').catch(() => undefined);
    await session.detach().catch(() => undefined);
    if (resized) await page.setViewportSize(viewport).catch(() => undefined);
    await nextFrames(page).catch(() => undefined);
  }
}
