import { VIEWPORTS, type Page } from '@clear-a11y/browser';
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
  detectReflowHorizontalScroll,
  reflowHorizontalScrollRule,
} from '../rules/reflow-horizontal-scroll.js';
import {
  detectStickyBars,
  REFLOW_STICKY_BARS_QUESTION,
  reflowStickyBarsRule,
  stickyBars,
} from '../rules/reflow-sticky-bars.js';
import {
  carouselMoved,
  detectReflowTwoDimensional,
  isCarouselControlName,
  isNextControlName,
  REFLOW_TWO_DIMENSIONAL_QUESTION,
  reflowTwoDimensionalRule,
} from '../rules/reflow-two-dimensional.js';
import { textResizeClippedRule } from '../rules/text-resize-clipped.js';
import { detectTextOverlap } from '../rules/text-overlap.js';
import type { ClipMeasure } from './clipping.js';
import { round, type VisualRun } from './context.js';
import { emitOverlaps, measureLayout, settle, type LayoutSnapshot } from './layout.js';
import type { ReflowMeasure, ReflowScroller } from './probe.js';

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
  let lost: LostContent | undefined;
  await page.setViewportSize({ width, height });
  try {
    await settle(page);
    const m: ReflowMeasure = await page.evaluate(() => window.__ca11yVisual.reflow());
    await reportScrolling(run, m);
    const after = await measureLayout(page);
    await emitOverlaps(run, detectTextOverlap(base.boxes, after.boxes), 'reflow');
    await reportClipping(run, base.clips, after.clips, rendered);
    const size = await page.evaluate(() => window.__ca11yVisual.viewportSize());
    await reportFixedCutOff(run, size);
    // Fixed and sticky bars are page furniture: measured once, in the page's own state.
    if (run.ctx.state === 'default') await reportStickyBars(run, size);
    if (wide) lost = await findLostContent(run, wide);
  } finally {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  // Reported at full width, so the screenshot shows what disappears at 320 px.
  if (lost) await reportLostContent(run, lost, viewport);
}

async function reportScrolling(run: VisualRun, m: ReflowMeasure): Promise<void> {
  if (detectReflowHorizontalScroll(m)) {
    for (const c of m.culprits.filter((x) => x.kind === 'content').slice(0, MAX_CULPRITS)) {
      await run.emit(reflowHorizontalScrollRule, {
        selector: c.selector,
        message: `At 320 CSS px wide the page scrolls horizontally (${m.scrollWidth}px of content in a ${m.viewportWidth}px viewport) because ${c.selector} is ${round(c.box.width, 0)}px wide. People who zoom in have to scroll sideways to read every line.`,
        evidence: {
          data: {
            viewport: REFLOW,
            documentScrollWidth: m.scrollWidth,
            viewportWidth: m.viewportWidth,
            elementWidth: round(c.box.width),
            elementRight: round(c.box.x + c.box.width),
          },
        },
        screenshot: true,
      });
    }
  }
  const media =
    m.scrollWidth > m.viewportWidth + 1 ? m.culprits.filter((c) => c.kind === 'media') : [];
  for (const c of media.slice(0, MAX_CULPRITS)) {
    await run.emit(reflowTwoDimensionalRule, {
      selector: c.selector,
      message: `At 320 CSS px wide this ${c.tag} is ${round(c.box.width, 0)}px wide and makes the page scroll horizontally. That is allowed only if it needs two dimensions to be understood (a map or diagram, for example).`,
      question: REFLOW_TWO_DIMENSIONAL_QUESTION,
      evidence: { data: { viewport: REFLOW, elementWidth: round(c.box.width) } },
    });
  }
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
 * True when the region is a carousel whose own previous/next buttons move it (#197): pressing
 * "next" changes its scroll position. The position is put back afterwards.
 */
async function worksAsCarousel(run: VisualRun, s: ReflowScroller): Promise<boolean> {
  const { page } = run.ctx;
  const controls = s.buttons
    .filter((b) => isCarouselControlName(b.name))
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
  for (const c of report) {
    const hidden = round(Math.max(c.extra.x, c.extra.y), 0);
    const cause = c.startedClipping
      ? ' At this width the page gives it a fixed size with overflow hidden that it does not have at full width.'
      : ' Its size is fixed and overflow is hidden, so the text has nowhere to go.';
    await run.emit(reflowClippedRule, {
      selector: c.after.selector,
      tier: c.tier,
      message: c.truncated
        ? `At 320 CSS px wide, ${c.after.selector} shortens its text to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who zoom in lose the rest unless it is available another way.`
        : `At 320 CSS px wide, ${c.after.selector} cuts off ${hidden}px of its text.${cause} People who zoom in to read lose that content.`,
      ...(c.truncated ? { question: REFLOW_TRUNCATED_QUESTION } : {}),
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

async function reportStickyBars(
  run: VisualRun,
  size: { width: number; height: number },
): Promise<void> {
  const { page } = run.ctx;
  // Halfway down the page, where reading happens: sticky headers are stuck there.
  await page.evaluate(() => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.max(0, Math.round(max / 2)));
  });
  await settle(page);
  const r = stickyBars(await page.evaluate(() => window.__ca11yVisual.pinnedBars()), size);
  if (!detectStickyBars(r)) return;
  const main = r.bars.reduce((a, b) => (b.bottom - b.top > a.bottom - a.top ? b : a));
  const list = r.bars.map((b) => b.selector).join(', ');
  const covered = round(r.covered, 0);
  await run.emit(reflowStickyBarsRule, {
    selector: main.selector,
    message: `At 320 × 256 CSS px, ${r.bars.length === 1 ? `${main.selector} stays` : `${r.bars.length} bars (${list}) stay`} on screen while the page scrolls and cover ${round(r.share * 100, 0)}% of its height (${covered}px of ${size.height}px), leaving ${round(size.height - r.covered, 0)}px to read the page in.`,
    question: REFLOW_STICKY_BARS_QUESTION,
    evidence: {
      data: {
        viewport: REFLOW,
        coveredPx: covered,
        share: round(r.share),
        bars: r.bars.map((b) => ({
          selector: b.selector,
          position: b.position,
          top: round(b.top),
          bottom: round(b.bottom),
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
  for (const t of fresh.filter((i) => i.toggle).slice(0, MAX_TOGGLES)) {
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
