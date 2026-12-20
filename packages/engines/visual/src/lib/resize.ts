import { getCdpSession, type CDPSession, type Page } from '@clear-a11y/browser';
import {
  controlTextNotResizedRule,
  detectControlTextNotResized,
} from '../rules/control-text-not-resized.js';
import {
  detectTextNotResizable,
  TEXT_NOT_RESIZABLE_QUESTION,
  textNotResizableRule,
  type TextNotResizable,
} from '../rules/text-not-resizable.js';
import { detectTextOverlap } from '../rules/text-overlap.js';
import {
  detectTextResizeClipped,
  TEXT_RESIZE_TRUNCATED_QUESTION,
  textResizeClippedRule,
  type ResizeMode,
} from '../rules/text-resize-clipped.js';
import type { ClipMeasure } from './clipping.js';
import { round, type VisualRun } from './context.js';
import { emitOverlaps, measureLayout, settle, type LayoutSnapshot } from './layout.js';
import type { FontMeasure, TextSizeSample } from './text-size.js';

/** Zoom-equivalent check only makes sense from a desktop-sized baseline. */
const MIN_ZOOM_BASELINE_WIDTH = 1024;
/** The second zoom layout: 200% zoom of a 1024 × 640 window (#198). */
const SMALL_WINDOW = { width: 1024, height: 640 };
/** Text elements and controls whose font size is compared; caps the work on large pages. */
const MAX_FONT_ELEMENTS = 600;
const MAX_NOT_RESIZABLE = 10;
const MAX_CONTROLS = 5;
/** Time an extra layout and its measurement need; skipped when less is left. */
const EXTRA_LAYOUT_MS = 1_500;
/** Chromium's own form-control font size (`-webkit-small-control`): 16px less 2pt. */
const CHROMIUM_CONTROL_FONT_SIZE = 40 / 3;

/** One zoom layout: the CSS viewport the page gets when a window is zoomed. */
export interface ZoomLayout {
  width: number;
  height: number;
  /** The window this is the 200% zoom layout of. */
  window: { width: number; height: number };
  /** How much one CSS px is enlarged on screen relative to the scan viewport. */
  scale: number;
}

/**
 * The zoom layouts to check from a scan viewport (pure). 200% zoom gives the page half the CSS
 * px, so the first layout is half the viewport (640 × 400 from 1280 × 800). When the viewport is
 * wider than 1024 px, a second layout at 512 × 320 checks 200% zoom of a 1024 × 640 window too:
 * boxes that hold their text at 640 px can still cut it off at 512 px. Its `scale` is the zoom
 * that turns the scan viewport into that layout (2.5 from 1280 px), for text-size comparisons.
 * Viewports under 1024 px wide get none.
 */
export function zoomLayouts(viewport: { width: number; height: number }): ZoomLayout[] {
  if (viewport.width < MIN_ZOOM_BASELINE_WIDTH) return [];
  const first: ZoomLayout = {
    width: Math.round(viewport.width / 2),
    height: Math.round(viewport.height / 2),
    window: { width: viewport.width, height: viewport.height },
    scale: 2,
  };
  const second: ZoomLayout = {
    width: SMALL_WINDOW.width / 2,
    height: SMALL_WINDOW.height / 2,
    window: SMALL_WINDOW,
    scale: viewport.width / (SMALL_WINDOW.width / 2),
  };
  return second.width < first.width ? [first, second] : [first];
}

const size = (l: { width: number; height: number }) => `${l.width}x${l.height}`;
const dims = (l: { width: number; height: number }) => `${l.width} × ${l.height}`;

async function reportClipping(
  run: VisualRun,
  base: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  mode: ResizeMode,
  renderedBefore: ReadonlySet<number>,
  layout?: ZoomLayout,
) {
  for (const c of detectTextResizeClipped(base, after, mode, { renderedBefore })) {
    const how = layout
      ? `At 200% zoom of a ${dims(layout.window)} window (the page gets ${dims(layout)} CSS px)`
      : 'With every font size doubled (text-only resize)';
    const hidden = round(Math.max(c.extra.x, c.extra.y), 0);
    const cause = c.startedClipping
      ? ' At this size the page gives it a fixed size with overflow hidden that it does not have at full size, so it cuts off'
      : '';
    await run.emit(textResizeClippedRule, {
      selector: c.after.selector,
      tier: c.tier,
      message: c.truncated
        ? `${how}, ${c.after.selector} shortens its text to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who enlarge text lose the rest unless it is available another way.`
        : cause
          ? `${how}, ${c.after.selector} cuts off ${hidden}px of its text.${cause} the enlarged text.`
          : `${how}, ${c.after.selector} cuts off ${hidden}px of its text because its size is fixed and overflow is hidden.`,
      ...(c.truncated ? { question: TEXT_RESIZE_TRUNCATED_QUESTION } : {}),
      evidence: {
        data: {
          mode,
          ...(layout ? { layout: size(layout), window: size(layout.window) } : {}),
          before: c.startedClipping
            ? 'not clipping'
            : {
                clientWidth: c.before.clientWidth,
                clientHeight: c.before.clientHeight,
                scrollWidth: c.before.scrollWidth,
                scrollHeight: c.before.scrollHeight,
              },
          after: {
            clientWidth: c.after.clientWidth,
            clientHeight: c.after.clientHeight,
            scrollWidth: c.after.scrollWidth,
            scrollHeight: c.after.scrollHeight,
          },
        },
      },
      screenshot: true,
    });
  }
}

const fontSizes = (page: Page): Promise<FontMeasure[]> =>
  page.evaluate((max) => window.__ca11yVisual.fontSizes(max), MAX_FONT_ELEMENTS);

/**
 * Runs `fn` with the browser's default text sizes multiplied by `factor`, like a person raising
 * the text size in Chromium's settings (CDP `Page.setFontSizes`). Text in rem, em, % or keywords
 * grows; text in px, pt or viewport units doesn't. Returns undefined, without running `fn`, when
 * the setting can't be changed (no CDP, or the page shows no change).
 */
async function withTextSize<T>(
  page: Page,
  factor: number,
  fn: (defaults: { control: number }) => Promise<T>,
): Promise<T | undefined> {
  const defaults = await page.evaluate(() => window.__ca11yVisual.defaultFontSizes());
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
    const now = await page.evaluate(() => window.__ca11yVisual.defaultFontSizes());
    if (now.standard < defaults.standard * factor - 0.5) return undefined;
    return await fn(defaults);
  } finally {
    await set(defaults.standard, defaults.fixed).catch(() => undefined);
    await settle(page).catch(() => undefined);
    await session.detach().catch(() => undefined);
  }
}

function notResizableMessage(r: TextNotResizable): string {
  const steps = r.growth
    .map((g) =>
      g.method === 'zoom'
        ? `${round(g.fontSize, 1)}px in the ${g.layout.replace('x', ' × ')} zoom layout`
        : `${round(g.fontSize, 1)}px with the default text size doubled`,
    )
    .join(', ');
  const sel = r.base.selector;
  const pct = round(r.best * 100, 0);
  return r.tier === 'violation'
    ? `${sel} doesn't get bigger when people zoom in or enlarge text: its font size goes from ${round(r.base.fontSize, 1)}px to ${steps}, so on screen it stays at ${pct}% of its size at most. Text sized in viewport units (vw, vh) behaves like this. People with low vision can't enlarge it.`
    : `${sel} grows to at most ${pct}% of its size when the page is zoomed or the default text size is doubled: its font size goes from ${round(r.base.fontSize, 1)}px to ${steps}.`;
}

/**
 * SC 1.4.4. (a) 200% zoom equivalent: browser zoom halves the CSS viewport, so lay the page out
 * at half the width and height, and again at 512 × 320 (200% of a 1024 × 640 window). (b)
 * Text-only resize: double every element's computed font size. (c) Text that doesn't grow: compare
 * font sizes at the baseline, in the zoom layouts and with the browser's default text size
 * doubled (F94), and form controls that keep their size while the page's text grows (F80).
 */
export async function checkTextResize(run: VisualRun, base: LayoutSnapshot): Promise<void> {
  const { page, viewport } = run.ctx;
  // The baseline: which elements show text, and how big it is.
  const rendered = new Set(await page.evaluate(() => window.__ca11yVisual.renderedTextIds()));
  const baseFonts = await fontSizes(page);
  const samples: TextSizeSample[] = [];

  const layouts = zoomLayouts(viewport);
  try {
    for (const [i, layout] of layouts.entries()) {
      if (i > 0 && run.outOfTime(EXTRA_LAYOUT_MS)) break;
      await page.setViewportSize({ width: layout.width, height: layout.height });
      // The first layout gets the full measurement (overlap too); the second only clipping and
      // text size, to stay inside the time budget.
      const clips =
        i === 0
          ? await measureLayout(page).then(async (after) => {
              await emitOverlaps(run, detectTextOverlap(base.boxes, after.boxes), 'zoom');
              return after.clips;
            })
          : await settle(page).then(() => page.evaluate(() => window.__ca11yVisual.clipping()));
      await reportClipping(run, base.clips, clips, 'zoom', rendered, layout);
      samples.push({
        method: 'zoom',
        scale: layout.scale,
        layout: size(layout),
        fonts: await fontSizes(page),
      });
    }
  } finally {
    if (layouts.length)
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
  }

  await page.evaluate(() => window.__ca11yVisual.scaleFonts(2));
  try {
    const after = await measureLayout(page);
    await reportClipping(run, base.clips, after.clips, 'text-only', rendered);
    await emitOverlaps(run, detectTextOverlap(base.boxes, after.boxes), 'text-only');
  } finally {
    await page.evaluate(() => window.__ca11yVisual.restoreFonts());
  }

  if (!run.outOfTime(EXTRA_LAYOUT_MS)) {
    const bigger = await withTextSize(page, 2, async (defaults) => {
      const fonts = await fontSizes(page);
      const uaSizes = [CHROMIUM_CONTROL_FONT_SIZE];
      if (Number.isFinite(defaults.control)) uaSizes.push(defaults.control);
      const controls = detectControlTextNotResized(baseFonts, fonts, uaSizes);
      for (const c of controls.slice(0, MAX_CONTROLS)) {
        await run.emit(controlTextNotResizedRule, {
          selector: c.after.selector,
          message: `With the browser's default text size doubled, the page's text grows to ${round(c.pageGrowth * 100, 0)}% but the text in ${c.after.selector} stays at ${round(c.after.fontSize, 1)}px (${round(c.growth * 100, 0)}%), because its font size is fixed. People who enlarge text can read the labels but not what they type or pick.`,
          evidence: {
            data: {
              fontSizeBefore: round(c.before.fontSize),
              fontSizeAfter: round(c.after.fontSize),
              pageTextGrowth: round(c.pageGrowth),
              defaultTextSize: '200%',
            },
          },
          screenshot: true,
        });
      }
      return fonts;
    });
    if (bigger)
      samples.push({ method: 'text-size', scale: 1, layout: size(viewport), fonts: bigger });
  }

  // F94 needs at least one zoom layout; text-size alone can't tell zoom would fail.
  if (!samples.some((s) => s.method === 'zoom')) return;
  for (const r of detectTextNotResizable(baseFonts, samples).slice(0, MAX_NOT_RESIZABLE)) {
    await run.emit(textNotResizableRule, {
      selector: r.base.selector,
      tier: r.tier,
      message: notResizableMessage(r),
      ...(r.tier === 'needs-review' ? { question: TEXT_NOT_RESIZABLE_QUESTION } : {}),
      evidence: {
        data: {
          fontSize: round(r.base.fontSize),
          viewport: size(viewport),
          bestGrowth: round(r.best),
          measured: r.growth.map((g) => ({
            method: g.method,
            layout: g.layout,
            fontSize: round(g.fontSize),
            growth: round(g.growth),
          })),
        },
      },
    });
  }
}
