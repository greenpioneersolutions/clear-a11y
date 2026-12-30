import type { Rect } from '@clear-a11y/core';
import { takeScreenshot } from './screenshot-mask.js';
import type { PageContext } from './types.js';

/** Pads a rect and clamps it to the page, for evidence crops that show some context. */
export function padRect(rect: Rect, pad: number, page: { width: number; height: number }): Rect {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const right = Math.min(page.width, Math.ceil(rect.x + rect.width + pad));
  const bottom = Math.min(page.height, Math.ceil(rect.y + rect.height + pad));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

/**
 * `deepSelector` notation (`host >>> inner`) as a Playwright selector: Playwright's CSS engine
 * pierces open shadow roots, and `>>` searches the next part inside each match of the previous one.
 */
export function toPlaywrightSelector(selector: string): string {
  return selector.split(' >>> ').join(' >> ');
}

/**
 * PNG bytes of a screenshot crop around the first element matching `selector` (CSS, or
 * `deepSelector` notation), without saving it. For engines that add to the crop before saving it
 * (engine-states puts a grayscale copy next to it). Undefined when screenshots are off or the
 * element isn't visible. On a flow step with masking (`ctx.screenshotMasking`) the capture is
 * masked, and undefined when the mask can't be computed (ADR 0036, section 4).
 */
export async function captureElementPng(
  ctx: PageContext,
  selector: string,
  pad = 16,
): Promise<Uint8Array | undefined> {
  if (!ctx.config.output.screenshots) return undefined;
  try {
    const box = await ctx.page
      .locator(toPlaywrightSelector(selector))
      .first()
      .boundingBox({ timeout: 1_000 });
    if (!box || box.width === 0 || box.height === 0) return undefined;
    const size = await ctx.page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      sx: window.scrollX,
      sy: window.scrollY,
    }));
    const clip = padRect(
      { x: box.x + size.sx, y: box.y + size.sy, width: box.width, height: box.height },
      pad,
      size,
    );
    // caret 'initial': hiding the caret makes Playwright set and then clear an inline caret-color on
    // every input, which leaves `style=""` behind. Live scans (the extension, the Playwright fixture)
    // must not change the page they read.
    return await takeScreenshot(ctx, {
      clip,
      fullPage: true,
      animations: 'disabled',
      caret: 'initial',
    });
  } catch (err) {
    ctx.log.debug('screenshot failed', { selector, error: String(err) });
    return undefined;
  }
}

/**
 * Screenshot crop around the first element matching `selector` (CSS, or `deepSelector`
 * notation). Returns the artifact path, or undefined when screenshots are off or the element
 * isn't visible.
 */
export async function captureElement(
  ctx: PageContext,
  selector: string,
  name: string,
  pad = 16,
): Promise<string | undefined> {
  const data = await captureElementPng(ctx, selector, pad);
  if (!data) return undefined;
  try {
    return await ctx.artifacts.save(name, data);
  } catch (err) {
    ctx.log.debug('screenshot failed', { selector, error: String(err) });
    return undefined;
  }
}
