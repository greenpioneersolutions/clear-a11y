import { captureElement, withTextSize, withZoom, type Page } from '@clear-a11y/browser';
import {
  controlTextNotResizedRule,
  detectControlTextNotResized,
  PAGE_TEXT_GREW,
} from '../rules/control-text-not-resized.js';
import {
  detectResizeContentLost,
  resizeContentLostQuestion,
  resizeContentLostRule,
  type ResizeContentLost,
} from '../rules/resize-content-lost.js';
import {
  detectTextNotResizable,
  TEXT_NOT_RESIZABLE_QUESTION,
  textNotResizableRule,
  type TextNotResizable,
} from '../rules/text-not-resizable.js';
import { detectTextOverlap, textOverlapRule } from '../rules/text-overlap.js';
import {
  detectTextResizeClipped,
  TEXT_RESIZE_TRUNCATED_QUESTION,
  textResizeClippedRule,
  type ResizeMode,
} from '../rules/text-resize-clipped.js';
import {
  detectZoomShortcutBlocked,
  ZOOM_SHORTCUT_QUESTION,
  zoomShortcutBlockedRule,
} from '../rules/zoom-shortcut-blocked.js';
import { clipCause, describeDeclaration } from './clip-cause.js';
import { hiddenOverflow, type ClassifiedClip, type ClipMeasure } from './clipping.js';
import { round, type VisualRun } from './context.js';
import { emitOverlaps, measureLayout, settle, type LayoutSnapshot } from './layout.js';
import { declaredClipStyles } from './matched-styles.js';
import { contentItems, MAX_CONTENT_ITEMS } from './reflow.js';
import { pageTextGrowth, type FontMeasure, type TextSizeSample } from './text-size.js';
import { describeAnswer, truncationAnswer, type TruncationAnswer } from './truncation-answer.js';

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
/** Clipped boxes whose CSS is looked up through CDP, per layout. */
const MAX_CAUSES = 10;
/** "Before" crops per page view, and the time they need. */
const MAX_BEFORE_SHOTS = 5;
const BEFORE_SHOTS_MS = 2_000;
/** Shortened boxes whose page is searched for the full text, and elements searched each time. */
const MAX_ANSWER_LOOKUPS = 5;
const MAX_ANSWER_ELEMENTS = 3_000;
/** Regions with links or controls lost at 200% zoom reported per page, and items listed in each. */
const MAX_LOST_GROUPS = 3;
const MAX_LISTED = 20;

/**
 * How text-only resize was done: the browser's own default text size doubled (CDP
 * `Page.setFontSizes`, what people change in the settings), or, when the page's text doesn't
 * follow that setting (it is all in px) or CDP isn't there, every element's font size forced to
 * double with inline styles.
 */
export type TextOnlyMethod = 'text-size-setting' | 'font-sizes-forced';

const TEXT_ONLY_TEXT: Record<TextOnlyMethod, string> = {
  'text-size-setting': "With the browser's default text size doubled (text-only resize)",
  'font-sizes-forced': 'With every font size doubled (text-only resize)',
};

/** What one 1.4.4 check collects across its layouts. */
interface ResizeState {
  /** Findings that get a crop from before the change, in the order they were found. */
  shown: { ruleId: string; selector: string }[];
  /** The other way to the full text of a shortened box, by element id (null: none found). */
  answers: Map<number, TruncationAnswer | null>;
  lookups: number;
}

/**
 * Text-only resize at the browser's default text size, or forced font sizes, depending on the page
 * (pure): the setting is what people use, so it is preferred whenever the page's own text follows
 * it (median growth at least `PAGE_TEXT_GREW`). A page whose text is all in px doesn't, and
 * relies on zoom; the forced sizes still show what enlarged text would do to its boxes.
 */
export function textOnlyMethod(
  before: readonly FontMeasure[],
  withSetting: readonly FontMeasure[] | undefined,
): TextOnlyMethod {
  if (!withSetting) return 'font-sizes-forced';
  const growth = pageTextGrowth(before, withSetting);
  return growth !== undefined && growth >= PAGE_TEXT_GREW
    ? 'text-size-setting'
    : 'font-sizes-forced';
}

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

const sizesOf = (m: ClipMeasure) => ({
  clientWidth: m.clientWidth,
  clientHeight: m.clientHeight,
  scrollWidth: m.scrollWidth,
  scrollHeight: m.scrollHeight,
});

/**
 * The other way to a shortened box's full text, looked up once per box and at most
 * `MAX_ANSWER_LOOKUPS` times per page view; undefined when there is none or the cap is reached.
 */
async function answerFor(
  run: VisualRun,
  id: number,
  state: ResizeState,
): Promise<TruncationAnswer | undefined> {
  const known = state.answers.get(id);
  if (known !== undefined) return known ?? undefined;
  if (state.lookups >= MAX_ANSWER_LOOKUPS) return undefined;
  state.lookups++;
  const facts = await run.ctx.page.evaluate(
    ([x, max]) => window.__ca11yVisual.truncationFacts(x, max),
    [id, MAX_ANSWER_ELEMENTS] as const,
  );
  const answer = facts ? truncationAnswer(facts) : undefined;
  state.answers.set(id, answer ?? null);
  return answer;
}

interface ClipContext {
  layout?: ZoomLayout;
  method?: TextOnlyMethod;
  /** The page's `devicePixelRatio` in the zoom layout, when zoom raised it as browsers do. */
  ratio?: number;
}

/** Evidence data that says which zoom layout a finding comes from. */
const layoutData = (layout: ZoomLayout, ratio: number | undefined) => ({
  layout: size(layout),
  window: size(layout.window),
  ...(ratio ? { devicePixelRatio: ratio } : {}),
});

async function reportClipping(
  run: VisualRun,
  base: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  mode: ResizeMode,
  renderedBefore: ReadonlySet<number>,
  state: ResizeState,
  where: ClipContext,
) {
  const { layout, method = 'font-sizes-forced', ratio } = where;
  const how = layout
    ? `At 200% zoom of a ${dims(layout.window)} window (the page gets ${dims(layout)} CSS px)`
    : TEXT_ONLY_TEXT[method];
  const at = layout ? layoutData(layout, ratio) : { method };
  const kept: ClassifiedClip[] = [];
  for (const c of detectTextResizeClipped(base, after, mode, { renderedBefore })) {
    // Shortened at a clean edge: look for the full text on the page before asking (#198).
    const answer = c.truncated ? await answerFor(run, c.after.id, state) : undefined;
    if (!answer) {
      kept.push(c);
      continue;
    }
    run.ctx.recordPass?.({
      ruleId: textResizeClippedRule.id,
      wcag: textResizeClippedRule.wcag,
      selector: c.after.selector,
      evidence: {
        data: {
          mode,
          ...at,
          truncated: true,
          answer: { ...answer, note: describeAnswer(answer) },
          after: sizesOf(c.after),
        },
      },
    });
  }
  if (!kept.length) return;
  // Name the CSS behind the clip, read in this layout (a media query may set it only here).
  const declared = await declaredClipStyles(
    run.ctx.page,
    kept
      .filter((c) => !c.truncated)
      .slice(0, MAX_CAUSES)
      .map((c) => c.after.id),
  );
  for (const c of kept) {
    const hidden = round(Math.max(c.extra.x, c.extra.y), 0);
    const decl = declared.get(c.after.id);
    const cause = decl ? clipCause(hiddenOverflow(c.after), decl, { change: 'resize' }) : undefined;
    const named = cause?.declarations.map(describeDeclaration).join(' and ');
    const why = named
      ? ` because of ${named}`
      : ' because its size is fixed and overflow is hidden';
    const started = c.startedClipping
      ? ' At this size the page gives it a fixed size with overflow hidden that it does not have at full size.'
      : '';
    await run.emit(textResizeClippedRule, {
      selector: c.after.selector,
      tier: c.tier,
      message: c.truncated
        ? `${how}, ${c.after.selector} shortens its text to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who enlarge text lose the rest unless it is available another way.`
        : `${how}, ${c.after.selector} cuts off ${hidden}px of its text${why}.${started}`,
      ...(c.truncated ? { question: TEXT_RESIZE_TRUNCATED_QUESTION } : {}),
      ...(cause ? { fix: cause.fix } : {}),
      evidence: {
        data: {
          mode,
          ...at,
          before: c.startedClipping ? 'not clipping' : sizesOf(c.before),
          after: sizesOf(c.after),
          ...(cause
            ? {
                cause: cause.declarations.map((d) => ({
                  property: d.property,
                  value: d.value,
                  selector: d.selector,
                  ...(d.source ? { source: d.source } : {}),
                  ...(d.sheet ? { sheet: d.sheet } : {}),
                })),
              }
            : {}),
        },
      },
      screenshot: true,
    });
    state.shown.push({ ruleId: textResizeClippedRule.id, selector: c.after.selector });
  }
}

const fontSizes = (page: Page): Promise<FontMeasure[]> =>
  page.evaluate((max) => window.__ca11yVisual.fontSizes(max), MAX_FONT_ELEMENTS);

/**
 * Computed font size of each element's parent, by probe id: the slot it is assigned to, else its
 * parent element, else its shadow host (where CSS inherits from). Left out when either is gone.
 */
async function parentFontSizes(page: Page, ids: readonly number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const sizes = await page.evaluate(
    (list) =>
      list.map((id) => {
        const el = window.__ca11yVisual.element(id);
        if (!el) return null;
        const root = el.getRootNode();
        const parent =
          el.assignedSlot ??
          el.parentElement ??
          (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? (root as ShadowRoot).host : null);
        const view = parent?.ownerDocument.defaultView;
        const size = parent && view ? parseFloat(view.getComputedStyle(parent).fontSize) : NaN;
        return Number.isFinite(size) ? size : null;
      }),
    [...ids],
  );
  const out = new Map<number, number>();
  for (const [i, size] of sizes.entries()) {
    const id = ids[i];
    if (id !== undefined && size !== null) out.set(id, size);
  }
  return out;
}

/** Characters of each element's own text (its text nodes, spaces collapsed), by probe id. */
async function ownTextLengths(page: Page, ids: readonly number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const lengths = await page.evaluate(
    (list) =>
      list.map((id) => {
        const el = window.__ca11yVisual.element(id);
        let chars = 0;
        for (const node of el ? Array.from(el.childNodes) : [])
          if (node.nodeType === Node.TEXT_NODE)
            chars += (node.textContent ?? '').replace(/\s+/g, ' ').trim().length;
        return chars;
      }),
    [...ids],
  );
  return new Map(ids.map((id, i) => [id, lengths[i] ?? 0]));
}

/**
 * Whether the text's font size dropped in CSS px when the page was zoomed with the pixel ratio
 * raised, and not because of the narrower viewport (pure): it is under 75% of its size in the
 * first zoom layout and the same size in the second, narrower one, where text sized in viewport
 * units shrinks again. `ratioShown` says the page saw the zoomed `devicePixelRatio`. False with
 * fewer than two zoom layouts, where the two causes can't be told apart. Only picks the wording.
 */
export function shrinksWithRatio(r: TextNotResizable, ratioShown: boolean): boolean {
  if (!ratioShown) return false;
  const [first, second] = r.growth.filter((g) => g.method === 'zoom');
  if (!first || !second) return false;
  return (
    first.fontSize < r.base.fontSize * 0.75 && Math.abs(second.fontSize - first.fontSize) < 0.5
  );
}

function notResizableMessage(r: TextNotResizable, ratioShown: boolean): string {
  const steps = r.growth
    .map((g) =>
      g.method === 'zoom'
        ? `${round(g.fontSize, 1)}px in the ${g.layout.replace('x', ' × ')} zoom layout`
        : `${round(g.fontSize, 1)}px with the default text size doubled`,
    )
    .join(', ');
  const sel = r.base.selector;
  const pct = round(r.best * 100, 0);
  const why = shrinksWithRatio(r, ratioShown)
    ? ' Its font size drops in both zoom layouts while the pixel ratio is doubled, which is what a script or a `resolution` media query that reads devicePixelRatio does: browser zoom raises it.'
    : '';
  return r.tier === 'violation'
    ? `${sel} doesn't get bigger when people zoom in or enlarge text: its font size goes from ${round(r.base.fontSize, 1)}px to ${steps}, so on screen it stays at ${pct}% of its size at most.${why || ' Text sized in viewport units (vw, vh) behaves like this.'} People with low vision can't enlarge it.`
    : `${sel} grows to at most ${pct}% of its size when the page is zoomed or the default text size is doubled: its font size goes from ${round(r.base.fontSize, 1)}px to ${steps}.${why}`;
}

async function reportControls(
  run: VisualRun,
  baseFonts: readonly FontMeasure[],
  baseParents: ReadonlyMap<number, number>,
  fonts: readonly FontMeasure[],
  defaults: { control: number },
): Promise<void> {
  const uaSizes = [CHROMIUM_CONTROL_FONT_SIZE];
  if (Number.isFinite(defaults.control)) uaSizes.push(defaults.control);
  // Most pages have no candidate: the parents' sizes and the characters are only read when one
  // is, to rule out controls that follow the text around them and pages whose text is mostly px.
  const candidates = detectControlTextNotResized(baseFonts, fonts, uaSizes);
  if (!candidates.length) return;
  const { page } = run.ctx;
  const controls = detectControlTextNotResized(baseFonts, fonts, uaSizes, {
    parentBefore: baseParents,
    parentAfter: await parentFontSizes(
      page,
      candidates.map((c) => c.before.id),
    ),
    chars: await ownTextLengths(
      page,
      baseFonts.filter((f) => !f.control).map((f) => f.id),
    ),
  });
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
}

/**
 * Crops of the flagged elements before the change (the page as it is at the scan viewport, with
 * its own text size), added to their findings as `beforeScreenshot`, next to the crop taken with
 * the change. Extra evidence, not coverage: skipped quietly when screenshots are off or time is
 * short. Costs nothing on pages without findings.
 */
async function addBeforeShots(run: VisualRun, state: ResizeState): Promise<void> {
  if (!state.shown.length || !run.ctx.config.output.screenshots) return;
  if (run.timeLeft() < BEFORE_SHOTS_MS) return;
  const done = new Map<string, string | undefined>();
  for (const { ruleId, selector } of state.shown) {
    if (!done.has(selector)) {
      if (done.size >= MAX_BEFORE_SHOTS) continue;
      done.set(selector, await captureElement(run.ctx, selector, 'visual-text-resize-before'));
    }
    const shot = done.get(selector);
    if (shot) run.addEvidenceData(ruleId, selector, { beforeScreenshot: shot });
  }
}

async function reportLostContent(
  run: VisualRun,
  lost: ResizeContentLost,
  layout: ZoomLayout,
): Promise<void> {
  for (const g of lost.groups.slice(0, MAX_LOST_GROUPS)) {
    const names = g.items.map((i) => i.label || i.selector);
    const shown = names
      .slice(0, 5)
      .map((n) => `"${n}"`)
      .join(', ');
    const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
    const n = g.items.length;
    await run.emit(resizeContentLostRule, {
      selector: g.region,
      message: `At 200% zoom of a ${dims(layout.window)} window (the page gets ${dims(layout)} CSS px), ${n === 1 ? 'a link or control' : `${n} links and controls`} in ${g.region} that the page shows at full size ${n === 1 ? 'disappears' : 'disappear'}: ${shown}${more}. Nothing new appears at that size, such as a menu button, that could lead to ${n === 1 ? 'it' : 'them'}. The screenshot shows the region at full size.`,
      question: resizeContentLostQuestion(names),
      evidence: {
        data: {
          layout: size(layout),
          window: size(layout.window),
          missing: g.items.slice(0, MAX_LISTED).map((i) => ({
            selector: i.selector,
            kind: i.kind,
            name: i.label,
            ...(i.href ? { href: i.href } : {}),
          })),
        },
      },
      screenshot: true,
    });
  }
}

/**
 * SC 1.4.4. (a) 200% zoom equivalent: browser zoom halves the CSS viewport, so lay the page out
 * at half the width and height, and again at 512 × 320 (200% of a 1024 × 640 window), looking for
 * text cut off, text running into other text, and (first layout, default state) links and
 * controls that disappear. (b) Text-only resize: the browser's default text size doubled through
 * CDP `Page.setFontSizes`, or forced font sizes when the page's text doesn't follow that setting.
 * (c) Text that doesn't grow: compare font sizes at the baseline, in the zoom layouts and with the
 * default text size doubled (F94), and form controls that keep their size while the page's text
 * grows (F80). Shortened text is only asked about when the page offers no other way to the full
 * text; findings name the CSS that clips and carry crops from before and after the change.
 */
export async function checkTextResize(run: VisualRun, base: LayoutSnapshot): Promise<void> {
  const { page, viewport } = run.ctx;
  // The baseline: which elements show text, and how big it is.
  const rendered = new Set(await page.evaluate(() => window.__ca11yVisual.renderedTextIds()));
  const baseFonts = await fontSizes(page);
  // Each form control's parent size at the baseline, for controls that follow the text around them.
  const baseParents = await parentFontSizes(
    page,
    baseFonts.filter((f) => f.control).map((f) => f.id),
  );
  const samples: TextSizeSample[] = [];
  const state: ResizeState = { shown: [], answers: new Map(), lookups: 0 };

  const layouts = zoomLayouts(viewport);
  // Links and controls at full size, compared with the first zoom layout (page furniture: once,
  // in the page's own state).
  const fullItems =
    layouts.length && run.ctx.state === 'default' ? await contentItems(page) : undefined;
  let lost: { result: ResizeContentLost; layout: ZoomLayout } | undefined;
  /** Whether the page saw the zoomed pixel ratio in the zoom layouts. */
  let ratioShown = false;
  /** Measures one zoom layout; the page shows it already. */
  const measureLayoutAt = async (
    i: number,
    layout: ZoomLayout,
    ratio: number | undefined,
    refresh: () => Promise<void>,
  ): Promise<void> => {
    let clips: ClipMeasure[];
    if (i === 0) {
      // The first layout gets the full measurement: overlap and lost links and controls too.
      const after = await measureLayout(page);
      const overlaps = await emitOverlaps(run, detectTextOverlap(base.boxes, after.boxes), 'zoom', {
        screenshot: true,
        data: layoutData(layout, ratio),
      });
      for (const selector of overlaps) state.shown.push({ ruleId: textOverlapRule.id, selector });
      clips = after.clips;
      if (fullItems && fullItems.length < MAX_CONTENT_ITEMS) {
        await refresh();
        await page.evaluate(() => window.scrollTo(0, 0));
        const zoomed = await contentItems(page);
        const result =
          zoomed.length < MAX_CONTENT_ITEMS
            ? detectResizeContentLost(fullItems, zoomed)
            : undefined;
        if (result) lost = { result, layout };
      }
    } else {
      // The second only clipping and text size, to stay inside the time budget.
      await settle(page);
      clips = await page.evaluate(() => window.__ca11yVisual.clipping());
    }
    await reportClipping(run, base.clips, clips, 'zoom', rendered, state, { layout, ratio });
    // Screenshots above may have reset the pixel ratio; text that follows it is read with it.
    await refresh();
    samples.push({
      method: 'zoom',
      scale: layout.scale,
      layout: size(layout),
      fonts: await fontSizes(page),
    });
  };
  try {
    for (const [i, layout] of layouts.entries()) {
      if (i > 0 && run.outOfTime(EXTRA_LAYOUT_MS)) break;
      // Browser zoom: half the CSS px and twice the device pixel ratio, so pages that react to
      // the ratio (resolution media queries, scripts) are measured as people see them (#198).
      const zoomed = await withZoom(
        page,
        2,
        async (zoom) => {
          ratioShown = true;
          await measureLayoutAt(i, layout, zoom.deviceScaleFactor, zoom.refresh);
          return true;
        },
        { window: layout.window, settle },
      );
      if (zoomed) continue;
      // No CDP (not Chromium): the narrower viewport alone, at the page's own ratio.
      await page.setViewportSize({ width: layout.width, height: layout.height });
      await measureLayoutAt(i, layout, undefined, async () => undefined);
    }
  } finally {
    if (layouts.length) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
  }

  // Text-only resize, the way people do it: the browser's default text size doubled
  // (CDP `Page.setFontSizes`, through @clear-a11y/browser). Undefined when there's no CDP.
  const bigger = await withTextSize(
    page,
    2,
    async (defaults) => {
      const fonts = await fontSizes(page);
      const method = textOnlyMethod(baseFonts, fonts);
      if (method === 'text-size-setting') await measureTextOnly(run, base, rendered, state, method);
      await reportControls(run, baseFonts, baseParents, fonts, defaults);
      return { fonts, method };
    },
    { settle },
  );
  if (bigger)
    samples.push({ method: 'text-size', scale: 1, layout: size(viewport), fonts: bigger.fonts });
  // The page's text doesn't follow the setting (all px), or there is no CDP: force the sizes.
  const method = bigger?.method ?? textOnlyMethod(baseFonts, undefined);
  if (method === 'font-sizes-forced') {
    await page.evaluate(() => window.__ca11yVisual.scaleFonts(2));
    try {
      await measureTextOnly(run, base, rendered, state, method);
    } finally {
      await page.evaluate(() => window.__ca11yVisual.restoreFonts());
    }
  }

  await addBeforeShots(run, state);
  // Reported at full size, so the screenshot shows what disappears at 200% zoom.
  if (lost) await reportLostContent(run, lost.result, lost.layout);

  // F94 needs at least one zoom layout; text-size alone can't tell zoom would fail.
  if (!samples.some((s) => s.method === 'zoom')) return;
  for (const r of detectTextNotResizable(baseFonts, samples).slice(0, MAX_NOT_RESIZABLE)) {
    await run.emit(textNotResizableRule, {
      selector: r.base.selector,
      tier: r.tier,
      message: notResizableMessage(r, ratioShown),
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

/** Measures and reports one text-only resize (the page is already showing it). */
async function measureTextOnly(
  run: VisualRun,
  base: LayoutSnapshot,
  rendered: ReadonlySet<number>,
  state: ResizeState,
  method: TextOnlyMethod,
): Promise<void> {
  const after = await measureLayout(run.ctx.page);
  await reportClipping(run, base.clips, after.clips, 'text-only', rendered, state, { method });
  const overlaps = await emitOverlaps(
    run,
    detectTextOverlap(base.boxes, after.boxes),
    'text-only',
    {
      screenshot: true,
      data: { method },
      ...(method === 'text-size-setting'
        ? { changeText: "when the browser's default text size is doubled" }
        : {}),
    },
  );
  for (const selector of overlaps) state.shown.push({ ruleId: textOverlapRule.id, selector });
}

/**
 * SC 1.4.4: scripts that cancel the browser's zoom-in shortcuts (Ctrl/Cmd + "+", Ctrl + wheel).
 * One page evaluation with synthetic events; run last, in the page's own state, because a page
 * may answer the keys with a zoom of its own.
 */
export async function checkZoomShortcuts(run: VisualRun): Promise<void> {
  const probe = await run.ctx.page.evaluate(() => window.__ca11yVisual.zoomShortcuts());
  const found = detectZoomShortcutBlocked(probe);
  if (!found) return;
  const list = found.blocked.join(', ');
  await run.emit(zoomShortcutBlockedRule, {
    selector: 'html',
    message: `A script on the page cancels the browser's zoom-in shortcuts (${list}) with preventDefault(), so pressing them or pinching doesn't enlarge the page. People who zoom that way have to find zoom in the browser menu, and may not know it is there.`,
    question: ZOOM_SHORTCUT_QUESTION,
    evidence: { data: { blocked: found.blocked } },
  });
}
