/**
 * Screenshot crops for the reading-order findings (#199 item 6). `at/reading-order`,
 * `at/announcement-order` and `at/layout-table-reading-order` carry each item's box in
 * `evidence.data.itemBoxes`, in reading order. Here the engine takes one crop around those boxes
 * and records which part of the page it shows in `evidence.data.screenshotClip`, so the HTML
 * report can draw each item's reading-order number where the page shows it.
 *
 * The clip math is pure (`orderClip`, `itemBoxesOf`), so it unit-tests without a browser.
 */
import { takeScreenshot, type PageContext } from '@clear-a11y/browser';
import type { Finding, Rect } from '@clear-a11y/core';

/** Most item boxes kept per finding: the evidence lists are capped at 30 items too. */
export const MAX_ITEM_BOXES = 30;
/** Order crops per page view, on top of the engine's violation crops. */
export const MAX_ORDER_SCREENSHOTS = 5;
/** CSS px of page around the items, so the crop shows some context. */
const PAD = 16;
/** No crop wider or taller than this (CSS px): a page-long crop is too big to embed or read. */
export const MAX_CLIP_SIDE = 2400;
/**
 * A crop is never more than this many times wider than tall, or taller than wide, where the page
 * allows. A thin strip shrinks to a few pixels high in a narrow report, and the numbers drawn on
 * it would no longer fit inside it.
 */
const MAX_ASPECT = 4;

/** Whole CSS px: the boxes come from layout, and sub-pixel precision only adds bytes. */
const box = (r: Rect): Rect => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  width: Math.round(r.width),
  height: Math.round(r.height),
});

/**
 * The boxes to record in `evidence.data.itemBoxes`: one per item, in reading order, in page CSS
 * px (document coordinates), at most `MAX_ITEM_BOXES`. Undefined when any item has no usable box,
 * because the list must line up with the reading order item for item. Pure.
 */
export function itemBoxesOf(rects: ReadonlyArray<Rect | undefined>): Rect[] | undefined {
  const kept = rects.slice(0, MAX_ITEM_BOXES);
  if (!kept.length) return undefined;
  const out: Rect[] = [];
  for (const r of kept) {
    if (
      !r ||
      ![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
      r.width <= 0 ||
      r.height <= 0
    )
      return undefined;
    out.push(box(r));
  }
  return out;
}

/** Grows `[start, start + size)` to `want` around its middle, kept inside `[0, limit)`. */
function grow(start: number, size: number, want: number, limit: number): [number, number] {
  if (size >= want) return [start, size];
  const target = Math.min(want, limit);
  let s = Math.round(start - (target - size) / 2);
  s = Math.max(0, Math.min(s, limit - target));
  return [s, target];
}

/**
 * The part of the page to crop: every item box plus `PAD` px around them, widened or heightened
 * so it is at most `MAX_ASPECT` times longer one way than the other, and kept on the page.
 * Undefined when there are no boxes or the crop would be wider or taller than `MAX_CLIP_SIDE`.
 * Pure.
 */
export function orderClip(
  boxes: readonly Rect[],
  page: { width: number; height: number },
): Rect | undefined {
  if (!boxes.length || page.width <= 0 || page.height <= 0) return undefined;
  const left = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) - PAD));
  const top = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y)) - PAD));
  const right = Math.min(page.width, Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + PAD));
  const bottom = Math.min(
    page.height,
    Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + PAD),
  );
  if (right <= left || bottom <= top) return undefined;
  const [y, height] = grow(top, bottom - top, Math.ceil((right - left) / MAX_ASPECT), page.height);
  const [x, width] = grow(left, right - left, Math.ceil(height / MAX_ASPECT), page.width);
  if (width > MAX_CLIP_SIDE || height > MAX_CLIP_SIDE) return undefined;
  return { x, y, width, height };
}

/** The finding's `evidence.data.itemBoxes`, when it carries them. */
function boxesIn(f: Finding): Rect[] | undefined {
  const v = f.evidence.data?.['itemBoxes'];
  return Array.isArray(v) && v.length ? (v as Rect[]) : undefined;
}

/**
 * Takes a crop around the items of each reading-order finding (at most `MAX_ORDER_SCREENSHOTS`
 * per page view) and sets `evidence.screenshot` and `evidence.data.screenshotClip`. Runs before
 * any probe changes the page, so the boxes still match what is on screen. Does nothing when
 * screenshots are off.
 */
export async function addOrderScreenshots(ctx: PageContext, findings: Finding[]): Promise<void> {
  if (!ctx.config.output.screenshots) return;
  let shots = 0;
  let page: { width: number; height: number } | undefined;
  for (const f of findings) {
    if (shots >= MAX_ORDER_SCREENSHOTS) break;
    const boxes = boxesIn(f);
    if (!boxes || f.evidence.screenshot) continue;
    try {
      page ??= await ctx.page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      const clip = orderClip(boxes, page);
      if (!clip) continue;
      // caret 'initial': as captureElementPng, so a live scan doesn't leave `style=""` on inputs.
      // Masked on a flow step that typed a value (ADR 0036, section 4).
      const data = await takeScreenshot(ctx, {
        clip,
        fullPage: true,
        animations: 'disabled',
        caret: 'initial',
      });
      const saved = await ctx.artifacts.save(f.ruleId.replace('/', '-'), data);
      if (!saved) continue;
      f.evidence.screenshot = saved;
      f.evidence.data = { ...(f.evidence.data ?? {}), screenshotClip: clip };
      shots++;
    } catch (err) {
      ctx.log.debug('order screenshot failed', { ruleId: f.ruleId, error: String(err) });
    }
  }
}
