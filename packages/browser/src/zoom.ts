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
   * Puts the zoomed size and pixel ratio back if something reset them (through the window size,
   * like the zoom itself), and waits for the page to lay out again. Call it after taking a
   * screenshot: Chromium's full-page capture swaps in the page's own device metrics while it
   * captures.
   */
  refresh: () => Promise<void>;
}

export interface ZoomOptions {
  /** The window to zoom. Default: the page's viewport (`page.viewportSize()`). */
  window?: WindowSize;
  /**
   * Waits after the zoom changes, before the page is read again and `fn` runs. Also the wait
   * between two reads while the page catches up with a change. Default: two animation frames.
   */
  settle?: (page: Page) => Promise<void>;
  /**
   * The longest wait, in ms, for the page to show each change of size or ratio. Default 1000.
   * A busy renderer can take several frames.
   */
  waitMs?: number;
}

/** Runs in the page (pass it to `page.evaluate`): the device pixel ratio. */
export function readDevicePixelRatio(): number {
  return window.devicePixelRatio;
}

/** What the page shows of the metrics: its pixel ratio and its CSS viewport width. */
export interface ShownMetrics {
  ratio: number;
  width: number;
}

/** Runs in the page (pass it to `page.evaluate`): the pixel ratio and the viewport width. */
export function readShownMetrics(): ShownMetrics {
  return { ratio: window.devicePixelRatio, width: window.innerWidth };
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
/** Default for `ZoomOptions.waitMs`. */
const WAIT_MS = 1_000;
/** Most reads per wait, so a `settle` that returns at once can't spin for the whole wait. */
const MAX_CHECKS = 60;

/**
 * Waits until the page shows what `ok` asks for: `settle`, then read, again until `ok` holds, at
 * most `waitMs` and `MAX_CHECKS` reads. True when it does.
 */
async function waitUntilShown(
  page: Page,
  settle: (page: Page) => Promise<void>,
  waitMs: number,
  ok: (shown: ShownMetrics) => boolean,
): Promise<boolean> {
  const end = Date.now() + waitMs;
  for (let i = 0; i < MAX_CHECKS; i++) {
    await settle(page);
    if (ok(await page.evaluate(readShownMetrics))) return true;
    if (Date.now() >= end) break;
  }
  return false;
}

/**
 * Runs `fn` with the page laid out the way browser zoom lays it out: the CSS viewport is the
 * window divided by `factor` (through Playwright, `page.setViewportSize`), and `devicePixelRatio`
 * is multiplied by `factor` (CDP `Emulation.setDeviceMetricsOverride` with `deviceScaleFactor`),
 * so `resolution` media queries, `srcset` and scripts that read the ratio see the zoom too
 * (https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio). Layout only: CSS
 * px measurements stay comparable with the unzoomed page, but screenshots taken inside `fn` have
 * `factor` times the pixels, so code that maps CSS px to screenshot pixels must not run there.
 *
 * Like browser zoom, the page gets the new size and the new ratio in one change. Chromium tells
 * `resize` and media query listeners about a size change, not about a ratio change alone, so the
 * zoomed metrics are always sent from a different size: first the window at the page's own ratio,
 * then the zoomed size and ratio. Each step waits (up to `waitMs`) until the page shows it, so a
 * busy renderer can't merge them, and a page that read the ratio when Playwright narrowed the
 * viewport reads it again at the zoomed one.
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
  const waitMs = options.waitMs ?? WAIT_MS;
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
  const override = (size: WindowSize, deviceScaleFactor: number) =>
    session.send('Emulation.setDeviceMetricsOverride', {
      width: size.width,
      height: size.height,
      deviceScaleFactor,
      mobile: false,
    });
  const wait = (ok: (shown: ShownMetrics) => boolean) => waitUntilShown(page, settle, waitMs, ok);
  const ratioShown = (shown: ShownMetrics) => Math.abs(shown.ratio - ratio) < RATIO_TOLERANCE;
  const zoomed = (shown: ShownMetrics) => shown.width === width && ratioShown(shown);
  /**
   * The window at the page's own ratio, then the zoomed size and ratio in one change. Also the
   * refresh after a screenshot: Chromium ignores an override equal to the session's last one.
   */
  const apply = async (): Promise<boolean> => {
    await override(win, base);
    await wait((shown) => shown.width === win.width);
    await override({ width, height }, ratio);
    // The ratio is what counts: a page whose width reads differently still gets the zoom.
    if (!(await wait(zoomed)) && !ratioShown(await page.evaluate(readShownMetrics))) return false;
    // The frame that showed the zoom may not have run the page's listeners yet.
    await settle(page);
    return true;
  };
  let resized = false;
  try {
    // Playwright's own metrics get the zoomed size too, so a screenshot that swaps them in
    // keeps the layout, and putting the viewport back makes Playwright send its metrics again.
    await page.setViewportSize({ width, height });
    resized = true;
    // The page shows Playwright's change before ours start, so the renderer can't merge them.
    await wait((shown) => shown.width === width);
    let shown: boolean;
    try {
      shown = await apply();
    } catch {
      return undefined;
    }
    if (!shown) return undefined;
    const refresh = async () => {
      if (ratioShown(await page.evaluate(readShownMetrics))) return;
      await apply();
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
