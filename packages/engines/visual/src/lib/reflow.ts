import { VIEWPORTS, type Page } from '@clear-a11y/browser';
import { isCommitLikeName } from '@clear-a11y/core';
import {
  detectReflowClipped,
  partitionReported,
  REFLOW_TRUNCATED_QUESTION,
  reflowClippedRule,
} from '../rules/reflow-clipped.js';
import {
  classifyLost,
  contentLostQuestion,
  groupByRegion,
  lostItems,
  newItems,
  reflowContentLostRule,
  stillLost,
  withLinkTarget,
  type ContentItem,
  type ContentLostVerdict,
} from '../rules/reflow-content-lost.js';
import { cutOffItems, reflowFixedCutOffRule } from '../rules/reflow-fixed-cut-off.js';
import {
  REFLOW_FIXED_TOO_TALL_QUESTION,
  reflowFixedTooTallRule,
  tallFixedCutOff,
  tallFixedTier,
} from '../rules/reflow-fixed-too-tall.js';
import {
  detectReflowHorizontalScroll,
  hasHorizontalScroll,
  reflowHorizontalScrollRule,
} from '../rules/reflow-horizontal-scroll.js';
import {
  detectStickyBars,
  REFLOW_STICKY_BARS_ACROSS_QUESTION,
  REFLOW_STICKY_BARS_QUESTION,
  reflowStickyBarsRule,
  stickyBars,
  stickyBarsAcross,
} from '../rules/reflow-sticky-bars.js';
import {
  carouselMoved,
  detectReflowTwoDimensional,
  isCarouselControlName,
  isNextControlName,
  REFLOW_TWO_DIMENSIONAL_QUESTION,
  reflowTwoDimensionalRule,
} from '../rules/reflow-two-dimensional.js';
import {
  detectReflowVerticalText,
  hasVerticalScroll,
  REFLOW_VERTICAL_BLOCK_QUESTION,
  reflowVerticalTextRule,
} from '../rules/reflow-vertical-text.js';
import { textResizeClippedRule } from '../rules/text-resize-clipped.js';
import { detectTextOverlap } from '../rules/text-overlap.js';
import { clipCause, describeDeclaration } from './clip-cause.js';
import { hiddenOverflow, type ClipMeasure } from './clipping.js';
import { round, type VisualRun } from './context.js';
import { emitOverlaps, measureLayout, settle, type LayoutSnapshot } from './layout.js';
import { declaredClipStyles, declaredStyles } from './matched-styles.js';
import type { ReflowCulprit, ReflowMeasure, ReflowScroller } from './probe.js';
import {
  describeReflowDeclaration,
  REFLOW_PROPERTIES,
  reflowCause,
  type ReflowCause,
  type ReflowDeclaration,
} from './reflow-cause.js';

/** Culprits reported per page; the first few root causes are enough to fix the layout. */
const MAX_CULPRITS = 5;
/** The lost-content comparison needs a wide layout to compare with (#197). */
const MIN_WIDE_WIDTH = 1024;
/** Links, buttons and controls compared; past this the page is skipped (the lists would differ). */
export const MAX_CONTENT_ITEMS = 3_000;
/** Menu buttons and other toggles opened at 320 px to look for the missing items. */
const MAX_TOGGLES = 4;
const TOGGLE_WAIT_MS = 250;
/** Time one toggle needs (open, measure, close); skipped when less is left. */
const TOGGLE_MS = 1_500;
/** Regions with missing items reported per page. */
const MAX_LOST_GROUPS = 3;
/** Items listed in a finding's evidence. */
const MAX_LISTED = 20;
/** Carousel buttons tried per region, and how long a smooth scroll gets. */
const MAX_CAROUSEL_TRIES = 2;
const CAROUSEL_WAIT_MS = 600;
/** Fixed elements measured per page. */
const MAX_FIXED = 20;
/** Clipped boxes and culprits whose CSS is looked up through CDP, per page. */
const MAX_CAUSES = 10;

const REFLOW = `${VIEWPORTS.reflow.width}x${VIEWPORTS.reflow.height}`;

/** Links, buttons and controls the page shows now, with only real link targets kept. */
export const contentItems = async (page: Page): Promise<ContentItem[]> =>
  (await page.evaluate((max) => window.__ca11yVisual.contentItems(max), MAX_CONTENT_ITEMS)).map(
    withLinkTarget,
  );

interface LostContent {
  verdict: ContentLostVerdict;
  groups: { region: string; items: ContentItem[] }[];
  opened: string[];
}

/**
 * SC 1.4.10: lay the page out at 320 x 256 CSS px and look for two-dimensional scrolling, text
 * cut off by boxes that don't grow, fixed content past the screen's edge, fixed or sticky bars
 * that cover most of the screen, and links and controls that disappear (F102).
 */
export async function checkReflow(run: VisualRun, base: LayoutSnapshot): Promise<void> {
  const { page, viewport } = run.ctx;
  const { width, height } = VIEWPORTS.reflow;
  // The wide layout: which elements show text, and which links, buttons and controls it offers.
  const rendered = new Set(await page.evaluate(() => window.__ca11yVisual.renderedTextIds()));
  const wide =
    viewport.width >= MIN_WIDE_WIDTH && run.ctx.state === 'default'
      ? await contentItems(page)
      : undefined;
  // Fixed elements already cut off at the page's own size: asked about, not failed, at 256 px.
  const cutAtFullSize = await tallFixedIds(run);
  let lost: LostContent | undefined;
  await page.setViewportSize({ width, height });
  try {
    await settle(page);
    const m: ReflowMeasure = await page.evaluate(() => window.__ca11yVisual.reflow());
    await reportScrolling(run, m);
    const after = await measureLayout(page);
    // A crop at 320 px shows the overlap where it happens (#197).
    await emitOverlaps(run, detectTextOverlap(base.boxes, after.boxes), 'reflow', {
      screenshot: true,
    });
    await reportClipping(run, base.clips, after.clips, rendered);
    const size = await page.evaluate(() => window.__ca11yVisual.viewportSize());
    await reportFixedCutOff(run, size);
    await reportFixedTooTall(run, size, cutAtFullSize);
    // Fixed and sticky bars are page furniture: measured once, in the page's own state.
    if (run.ctx.state === 'default') await reportStickyBars(run, size, m.writingMode);
    if (wide) lost = await findLostContent(run, wide);
  } finally {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  // Reported at full width, so the screenshot shows what disappears at 320 px.
  if (lost) await reportLostContent(run, lost, viewport);
}

/**
 * The CSS behind each culprit (and, for a flex row or grid, its parent), read through CDP, and
 * the cause it names (#197). Vertical pages keep the rule's general fix: the causes talk about
 * widths.
 */
async function culpritCauses(
  run: VisualRun,
  culprits: readonly ReflowCulprit[],
): Promise<Map<number, ReflowCause>> {
  const out = new Map<number, ReflowCause>();
  const some = culprits.slice(0, MAX_CAUSES);
  if (!some.length) return out;
  const ids = new Set<number>();
  for (const c of some) {
    ids.add(c.id);
    if (c.style.parent) ids.add(c.style.parent.id);
  }
  const declared = await declaredStyles(run.ctx.page, [...ids], REFLOW_PROPERTIES);
  for (const c of some) {
    const cause = reflowCause(
      c.style,
      declared.get(c.id),
      c.style.parent ? declared.get(c.style.parent.id) : undefined,
    );
    if (cause) out.set(c.id, cause);
  }
  return out;
}

const causeData = (ds: readonly ReflowDeclaration[]) =>
  ds.map((d) => ({
    property: d.property,
    value: d.value,
    selector: d.selector,
    ...(d.source ? { source: d.source } : {}),
    ...(d.sheet ? { sheet: d.sheet } : {}),
  }));

const culpritData = (c: ReflowCulprit, cause: ReflowCause | undefined) => ({
  computedWidth: c.style.width,
  computedMinWidth: c.style.minWidth,
  ...(cause ? { causeKind: cause.kind, cause: causeData(cause.declarations) } : {}),
});

async function reportScrolling(run: VisualRun, m: ReflowMeasure): Promise<void> {
  if (m.writingMode === 'vertical') {
    await reportVerticalPage(run, m);
    return;
  }
  const content = detectReflowHorizontalScroll(m)
    ? m.culprits.filter((x) => x.kind === 'content').slice(0, MAX_CULPRITS)
    : [];
  const media = hasHorizontalScroll(m) ? m.culprits.filter((c) => c.kind === 'media') : [];
  const causes = await culpritCauses(run, [...content, ...media.slice(0, MAX_CULPRITS)]);
  for (const c of content) {
    const cause = causes.get(c.id);
    await run.emit(reflowHorizontalScrollRule, {
      selector: c.selector,
      message: `At 320 CSS px wide the page scrolls horizontally (${m.scrollWidth}px of content in a ${m.viewportWidth}px viewport) because ${c.selector} is ${round(c.box.width, 0)}px wide${cause?.declarations.length ? ` (${cause.declarations.map(describeReflowDeclaration).join(' and ')})` : ''}. People who zoom in have to scroll sideways to read every line.`,
      ...(cause ? { fix: cause.fix } : {}),
      evidence: {
        data: {
          viewport: REFLOW,
          documentScrollWidth: m.scrollWidth,
          viewportWidth: m.viewportWidth,
          elementWidth: round(c.box.width),
          elementRight: round(c.box.x + c.box.width),
          ...culpritData(c, cause),
        },
      },
      screenshot: true,
    });
  }
  for (const c of media.slice(0, MAX_CULPRITS)) {
    const cause = causes.get(c.id);
    await run.emit(reflowTwoDimensionalRule, {
      selector: c.selector,
      message: `At 320 CSS px wide this ${c.tag} is ${round(c.box.width, 0)}px wide and makes the page scroll horizontally. That is allowed only if it needs two dimensions to be understood (a map or diagram, for example).`,
      question: REFLOW_TWO_DIMENSIONAL_QUESTION,
      ...(cause ? { fix: cause.fix } : {}),
      evidence: {
        data: { viewport: REFLOW, elementWidth: round(c.box.width), ...culpritData(c, cause) },
      },
    });
  }
  // A block of vertical text widens the page: its own lines may fit the height (#197).
  if (hasHorizontalScroll(m))
    for (const c of m.culprits.filter((x) => x.kind === 'vertical').slice(0, MAX_CULPRITS))
      await run.emit(reflowVerticalTextRule, {
        selector: c.selector,
        tier: 'needs-review',
        message: `At 320 CSS px wide the block of vertical text ${c.selector} is ${round(c.box.width, 0)}px wide and makes the page scroll horizontally (${m.scrollWidth}px of content in a ${m.viewportWidth}px viewport), while the rest of the page scrolls down.`,
        question: REFLOW_VERTICAL_BLOCK_QUESTION,
        fix: 'Keep vertical text inside the screen: give the block max-width: 100% and let it scroll sideways in its own region (overflow-x: auto, with a name and tabindex="0" so keyboard users can scroll it), or show it in horizontal lines on narrow screens.',
        evidence: {
          data: {
            viewport: REFLOW,
            documentScrollWidth: m.scrollWidth,
            viewportWidth: m.viewportWidth,
            elementWidth: round(c.box.width),
          },
        },
        screenshot: true,
      });
  let asked = 0;
  for (const s of m.scrollers.filter((x) => detectReflowTwoDimensional(x))) {
    if (asked >= MAX_CULPRITS) break;
    if (await worksAsCarousel(run, s)) continue;
    asked++;
    await run.emit(reflowTwoDimensionalRule, {
      selector: s.selector,
      message: `At 320 CSS px wide ${s.selector} scrolls horizontally (${s.scrollWidth}px of content in ${s.clientWidth}px). That is allowed only for content that needs two dimensions, like a data table or map.`,
      question: REFLOW_TWO_DIMENSIONAL_QUESTION,
      evidence: {
        data: { viewport: REFLOW, clientWidth: s.clientWidth, scrollWidth: s.scrollWidth },
      },
      screenshot: true,
    });
  }
}

/**
 * A page in a vertical writing mode reflows to the 256 CSS px height and scrolls sideways (#197):
 * content taller than the screen makes it scroll down too. Media that does so is asked about,
 * like a wide image on a horizontal page.
 */
async function reportVerticalPage(run: VisualRun, m: ReflowMeasure): Promise<void> {
  if (!hasVerticalScroll(m)) return;
  const tall = `${m.scrollHeight}px of content in a ${m.viewportHeight}px viewport`;
  if (detectReflowVerticalText(m))
    for (const c of m.culprits.filter((x) => x.kind === 'content').slice(0, MAX_CULPRITS))
      await run.emit(reflowVerticalTextRule, {
        selector: c.selector,
        message: `At 320 × 256 CSS px this page of vertical text scrolls down as well as sideways (${tall}) because ${c.selector} is ${round(c.box.height, 0)}px tall. Vertical text should wrap at the bottom of the screen, so people who zoom in have to scroll in two directions to read every line.`,
        evidence: {
          data: {
            viewport: REFLOW,
            writingMode: m.writingMode,
            documentScrollHeight: m.scrollHeight,
            viewportHeight: m.viewportHeight,
            elementHeight: round(c.box.height),
            elementBottom: round(c.box.y + c.box.height),
          },
        },
        screenshot: true,
      });
  for (const c of m.culprits.filter((x) => x.kind === 'media').slice(0, MAX_CULPRITS))
    await run.emit(reflowTwoDimensionalRule, {
      selector: c.selector,
      message: `At 320 × 256 CSS px this ${c.tag} is ${round(c.box.height, 0)}px tall and makes a page of vertical text scroll down as well as sideways. That is allowed only if it needs two dimensions to be understood (a map or diagram, for example).`,
      question: REFLOW_TWO_DIMENSIONAL_QUESTION,
      evidence: {
        data: { viewport: REFLOW, writingMode: m.writingMode, elementHeight: round(c.box.height) },
      },
    });
}

/**
 * Whether a control named `name` may be pressed: on a page a recorded flow reached
 * (`ctx.flowStep`, which may act for a signed-in account), never one with a commit-like name
 * (pay, place order, delete...), as the state explorer does (ADR 0035, Consequences). Pure.
 */
export function pressableOnPage(flowStep: boolean | undefined, name: string): boolean {
  return !(flowStep === true && isCommitLikeName(name));
}

/**
 * True when the region is a carousel whose own previous/next buttons move it (#197): pressing
 * "next" changes its scroll position. The position is put back afterwards.
 */
async function worksAsCarousel(run: VisualRun, s: ReflowScroller): Promise<boolean> {
  const { page } = run.ctx;
  const named = s.buttons.filter((b) => isCarouselControlName(b.name));
  const pressable = named.filter((b) => pressableOnPage(run.ctx.flowStep, b.name));
  // A control skipped on a flow page leaves the carousel unproven: the question stays, and the
  // report says the rule wasn't fully checked.
  if (pressable.length < named.length)
    run.ctx.reportIncomplete?.('incomplete', { ruleId: reflowTwoDimensionalRule.id });
  const controls = pressable
    .sort((a, b) => Number(isNextControlName(b.name)) - Number(isNextControlName(a.name)))
    .slice(0, MAX_CAROUSEL_TRIES);
  for (const b of controls) {
    if (run.outOfTime(CAROUSEL_WAIT_MS + 500)) return false;
    const scrollLeft = () => page.evaluate((id) => window.__ca11yVisual.scrollLeftOf(id), s.id);
    const before = await scrollLeft();
    if (before === undefined) return false;
    await page.evaluate((id) => window.__ca11yVisual.click(id), b.id);
    await page.waitForTimeout(CAROUSEL_WAIT_MS);
    const after = await scrollLeft();
    await page.evaluate(([id, left]) => window.__ca11yVisual.setScrollLeft(id, left), [
      s.id,
      before,
    ] as const);
    if (after !== undefined && carouselMoved(before, after)) return true;
  }
  return false;
}

async function reportClipping(
  run: VisualRun,
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  renderedBefore: ReadonlySet<number>,
): Promise<void> {
  const clips = detectReflowClipped(before, after, { renderedBefore });
  // Boxes already cut off at a 200% zoom layout are reported there (1.4.4); that finding now
  // cites 1.4.10 too instead of a second finding for the same box and the same fix.
  const atZoom = new Set(
    run.findings
      .filter((f) => f.ruleId === textResizeClippedRule.id && f.evidence.data?.['mode'] === 'zoom')
      .map((f) => f.target.selector),
  );
  const { report, alreadyReported } = partitionReported(clips, atZoom);
  for (const c of alreadyReported)
    run.alsoCite(
      textResizeClippedRule.id,
      c.after.selector,
      '1.4.10',
      ' At 320 CSS px wide (400% zoom) it is cut off too, which fails 1.4.10 Reflow.',
    );
  // Name the CSS behind the clip, read at 320 px (a media query may set it only here) (#197).
  const declared = await declaredClipStyles(
    run.ctx.page,
    report
      .filter((c) => !c.truncated)
      .slice(0, MAX_CAUSES)
      .map((c) => c.after.id),
  );
  for (const c of report) {
    const hidden = round(Math.max(c.extra.x, c.extra.y), 0);
    const decl = declared.get(c.after.id);
    const css = decl ? clipCause(hiddenOverflow(c.after), decl, { change: 'reflow' }) : undefined;
    const named = css?.declarations.map(describeDeclaration).join(' and ');
    const fixedBy = named
      ? ` It is cut off by ${named}.`
      : ' Its size is fixed and overflow is hidden, so the text has nowhere to go.';
    const cause = c.startedClipping
      ? ` At this width the page gives it a fixed size with overflow hidden that it does not have at full width.${named ? fixedBy : ''}`
      : fixedBy;
    await run.emit(reflowClippedRule, {
      selector: c.after.selector,
      tier: c.tier,
      message: c.truncated
        ? `At 320 CSS px wide, ${c.after.selector} shortens its text to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who zoom in lose the rest unless it is available another way.`
        : `At 320 CSS px wide, ${c.after.selector} cuts off ${hidden}px of its text.${cause} People who zoom in to read lose that content.`,
      ...(c.truncated ? { question: REFLOW_TRUNCATED_QUESTION } : {}),
      ...(css ? { fix: css.fix } : {}),
      evidence: {
        data: {
          viewport: REFLOW,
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
          ...(css
            ? {
                cause: css.declarations.map((d) => ({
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
  }
}

async function reportFixedCutOff(
  run: VisualRun,
  size: { width: number; height: number },
): Promise<void> {
  const fixed = await run.ctx.page.evaluate(
    (max) => window.__ca11yVisual.fixedElements(max),
    MAX_FIXED,
  );
  for (const f of fixed) {
    const cut = cutOffItems(f, size);
    if (!cut.length) continue;
    const hidden = round(Math.max(...cut.map((c) => c.hidden)), 0);
    const named = [...new Set(cut.map((c) => c.selector).filter(Boolean))];
    const what = cut.some((c) => c.kind === 'control') ? 'text and controls' : 'text';
    await run.emit(reflowFixedCutOffRule, {
      selector: f.selector,
      message: `At 320 CSS px wide the fixed element ${f.selector} (${round(f.box.width, 0)}px wide) runs past the edge of the screen: ${what} in ${named.slice(0, 3).join(', ')}${named.length > 3 ? ` and ${named.length - 3} more` : ''} ${named.length === 1 ? 'is' : 'are'} cut off by up to ${hidden}px. Fixed content doesn't scroll, so people who zoom in can't see or use that part.`,
      evidence: {
        data: {
          viewport: REFLOW,
          fixedLeft: round(f.box.x),
          fixedWidth: round(f.box.width),
          cutOff: cut.slice(0, MAX_LISTED).map((c) => ({
            selector: c.selector,
            kind: c.kind,
            hiddenPx: round(c.hidden),
          })),
        },
      },
      screenshot: true,
    });
  }
}

const tallFixed = (run: VisualRun) =>
  run.ctx.page.evaluate((max) => window.__ca11yVisual.tallFixedElements(max), MAX_FIXED);

/** Ids of fixed elements whose text or controls run past the top or bottom at the page's size. */
async function tallFixedIds(run: VisualRun): Promise<Set<number>> {
  const size = await run.ctx.page.evaluate(() => window.__ca11yVisual.viewportSize());
  const ids = new Set<number>();
  for (const f of await tallFixed(run)) if (tallFixedCutOff(f, size).items.length) ids.add(f.id);
  return ids;
}

/**
 * Fixed elements (dialogs, banners, drawers) taller than the 256 CSS px screen, whose text or
 * controls run past the top or bottom where nothing scrolls them into view (#197).
 */
async function reportFixedTooTall(
  run: VisualRun,
  size: { width: number; height: number },
  cutAtFullSize: ReadonlySet<number>,
): Promise<void> {
  for (const f of await tallFixed(run)) {
    const r = tallFixedCutOff(f, size);
    const tier = tallFixedTier(r, cutAtFullSize.has(f.id));
    if (!tier) continue;
    const tall = `${round(f.box.height, 0)}px tall, from ${round(f.box.y, 0)}px to ${round(f.box.y + f.box.height, 0)}px`;
    let message: string;
    if (r.items.length) {
      const hidden = round(Math.max(...r.items.map((c) => c.hidden)), 0);
      const named = [...new Set(r.items.map((c) => c.selector).filter(Boolean))];
      const what = r.items.some((c) => c.kind === 'control') ? 'text and controls' : 'text';
      message = `At 320 × 256 CSS px the fixed element ${f.selector} (${tall}) runs past the edge of the screen: ${what} in ${named.slice(0, 3).join(', ')}${named.length > 3 ? ` and ${named.length - 3} more` : ''} ${named.length === 1 ? 'is' : 'are'} cut off by up to ${hidden}px, and nothing scrolls ${named.length === 1 ? 'it' : 'them'} into view. Fixed content doesn't move when the page scrolls, so people who zoom in can't see or use that part.${cutAtFullSize.has(f.id) ? " It is cut off at the page's own size too." : ''}`;
    } else {
      const list = r.scrollers.map((s) => s.selector);
      message = `At 320 × 256 CSS px the fixed element ${f.selector} (${tall}) is taller than the screen. Its content scrolls inside ${list.slice(0, 3).join(', ')}, but that box runs ${round(Math.max(...r.scrollers.map((s) => s.hidden)), 0)}px past the edge, so its first or last lines may never come into view.`;
    }
    await run.emit(reflowFixedTooTallRule, {
      selector: f.selector,
      tier,
      message,
      ...(tier === 'needs-review' ? { question: REFLOW_FIXED_TOO_TALL_QUESTION } : {}),
      evidence: {
        data: {
          viewport: REFLOW,
          fixedTop: round(f.box.y),
          fixedHeight: round(f.box.height),
          ...(cutAtFullSize.has(f.id) ? { cutOffAtFullSize: true } : {}),
          cutOff: r.items.slice(0, MAX_LISTED).map((c) => ({
            selector: c.selector,
            kind: c.kind,
            hiddenPx: round(c.hidden),
          })),
          ...(r.scrollers.length
            ? {
                scrollers: r.scrollers.slice(0, MAX_LISTED).map((s) => ({
                  selector: s.selector,
                  hiddenPx: round(s.hidden),
                })),
              }
            : {}),
        },
      },
      screenshot: true,
    });
  }
}

async function reportStickyBars(
  run: VisualRun,
  size: { width: number; height: number },
  writingMode: ReflowMeasure['writingMode'],
): Promise<void> {
  const { page } = run.ctx;
  // A page of vertical text scrolls sideways: bars pinned to its sides are what cover it (#197).
  const across = writingMode === 'vertical';
  // Halfway along the page, where reading happens: sticky headers are stuck there. Pages that
  // run right to left (vertical-rl) scroll to negative x.
  await page.evaluate((sideways) => {
    const de = document.documentElement;
    if (!sideways) {
      const max = de.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.max(0, Math.round(max / 2)));
      return;
    }
    const max = Math.max(0, de.scrollWidth - window.innerWidth);
    const rtl = getComputedStyle(document.body ?? de).writingMode === 'vertical-rl';
    window.scrollTo((rtl ? -1 : 1) * Math.round(max / 2), 0);
  }, across);
  await settle(page);
  const pinned = await page.evaluate(() => window.__ca11yVisual.pinnedBars());
  const r = across ? stickyBarsAcross(pinned, size) : stickyBars(pinned, size);
  if (!detectStickyBars(r)) return;
  const extent = (b: (typeof r.bars)[number]) =>
    across ? (b.right ?? 0) - (b.left ?? 0) : b.bottom - b.top;
  const main = r.bars.reduce((a, b) => (extent(b) > extent(a) ? b : a));
  const list = r.bars.map((b) => b.selector).join(', ');
  const covered = round(r.covered, 0);
  const span = across ? size.width : size.height;
  await run.emit(reflowStickyBarsRule, {
    selector: main.selector,
    message: `At 320 × 256 CSS px, ${r.bars.length === 1 ? `${main.selector} stays` : `${r.bars.length} bars (${list}) stay`} on screen while the page scrolls and cover ${round(r.share * 100, 0)}% of its ${across ? 'width' : 'height'} (${covered}px of ${span}px), leaving ${round(span - r.covered, 0)}px to read the page in.${across ? ' The page is in a vertical writing mode, so it scrolls sideways.' : ''}`,
    question: across ? REFLOW_STICKY_BARS_ACROSS_QUESTION : REFLOW_STICKY_BARS_QUESTION,
    evidence: {
      data: {
        viewport: REFLOW,
        ...(across ? { writingMode } : {}),
        coveredPx: covered,
        share: round(r.share),
        bars: r.bars.map((b) => ({
          selector: b.selector,
          position: b.position,
          ...(across
            ? { left: round(b.left ?? 0), right: round(b.right ?? 0) }
            : { top: round(b.top), bottom: round(b.bottom) }),
        })),
      },
    },
    screenshot: true,
  });
}

/** Clicks a toggle again to close it; Escape when that didn't. */
async function closeToggle(page: Page, id: number): Promise<void> {
  await page.evaluate((x) => window.__ca11yVisual.click(x), id);
  await settle(page);
  if (await page.evaluate((x) => window.__ca11yVisual.toggleOpen(x), id)) {
    await page.keyboard.press('Escape');
    await settle(page);
  }
}

/**
 * F102: links, buttons and controls of the wide layout that the 320 px layout no longer shows.
 * Toggles that only appear at 320 px (menu buttons, a closed `<details>`) are opened one at a time
 * to look for the missing items, and closed again.
 */
async function findLostContent(
  run: VisualRun,
  wide: readonly ContentItem[],
): Promise<LostContent | undefined> {
  const { page } = run.ctx;
  if (wide.length >= MAX_CONTENT_ITEMS) return undefined;
  await page.evaluate(() => window.scrollTo(0, 0));
  const narrow = await contentItems(page);
  if (narrow.length >= MAX_CONTENT_ITEMS) return undefined;
  let lost = lostItems(wide, narrow);
  if (!lost.length) return undefined;
  const fresh = newItems(wide, narrow);
  const tried: ContentItem[] = [];
  const toggles = fresh.filter((i) => i.toggle);
  const pressable = toggles.filter((t) => pressableOnPage(run.ctx.flowStep, t.name));
  // A toggle skipped on a flow page is never tried, so no verdict is given (`classifyLost`), and
  // the report says the rule wasn't fully checked.
  if (pressable.length < toggles.length)
    run.ctx.reportIncomplete?.('incomplete', { ruleId: reflowContentLostRule.id });
  for (const t of pressable.slice(0, MAX_TOGGLES)) {
    if (!lost.length || run.outOfTime(TOGGLE_MS)) break;
    tried.push(t);
    await page.evaluate((id) => window.__ca11yVisual.click(id), t.id);
    await settle(page);
    await page.waitForTimeout(TOGGLE_WAIT_MS);
    lost = stillLost(lost, await contentItems(page));
    await closeToggle(page, t.id);
  }
  const verdict = classifyLost(lost, fresh, tried);
  return verdict
    ? { verdict, groups: groupByRegion(lost), opened: tried.map((t) => t.label || t.selector) }
    : undefined;
}

async function reportLostContent(
  run: VisualRun,
  lost: LostContent,
  viewport: { width: number; height: number },
): Promise<void> {
  for (const g of lost.groups.slice(0, MAX_LOST_GROUPS)) {
    const names = g.items.map((i) => i.label || i.selector);
    const shown = names
      .slice(0, 5)
      .map((n) => `"${n}"`)
      .join(', ');
    const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
    const n = g.items.length;
    const why =
      lost.verdict.reason === 'nothing-new'
        ? 'Nothing that appears at 320 px (no menu button or other control) leads to them.'
        : `The controls that only appear at 320 px (${lost.opened.map((o) => `"${o}"`).join(', ')}) were opened and don't show them either.`;
    await run.emit(reflowContentLostRule, {
      selector: g.region,
      tier: lost.verdict.tier,
      message: `At 320 CSS px wide, ${n === 1 ? 'a link or control' : `${n} links and controls`} in ${g.region} that the page shows at ${viewport.width}px ${n === 1 ? 'disappears' : 'disappear'}: ${shown}${more}. ${why} People who zoom in to 400% lose ${n === 1 ? 'it' : 'them'}. The screenshot shows the region at full width.`,
      question: contentLostQuestion(names),
      evidence: {
        data: {
          viewport: REFLOW,
          wideViewport: `${viewport.width}x${viewport.height}`,
          reason: lost.verdict.reason,
          opened: lost.opened,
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
