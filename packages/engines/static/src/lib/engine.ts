import {
  captureElement,
  ensureHelpers,
  type Engine,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import axe from 'axe-core';
import type { AxeResults, RunOptions } from 'axe-core';
import { AXE_TAGS, ENGINE_NAME, mapAxeResults } from './map-axe.js';
import {
  collectLabelContexts,
  collectLabelPieces,
  labelMismatchSelectors,
  refineLabelMismatches,
} from './label-mismatch.js';
import {
  collectFrames,
  frameNameMismatchFindings,
  frameTitleUniqueSelectors,
  refineFrameFindings,
} from './frames.js';
import { collectMetaViewports, metaViewportFindings } from './meta-viewport.js';
import { collectColorAttributes, colorWithoutBackgroundFindings } from './color-attributes.js';
import { applySharedSelectors, collectSharedSelectors } from './shared-selectors.js';
import {
  collectControls,
  collectPopupCovers,
  controlsQuestionSelectors,
  popupOverlapSelectors,
  settleControlsQuestions,
  settlePopupOverlaps,
} from './popup-questions.js';
import { collectSvgTexts, settleSvgTextQuestions, svgTextQuestionSelectors } from './svg-text.js';
import {
  collectListboxSelects,
  listboxSelectQuestionSelectors,
  settleListboxSelectQuestions,
} from './listbox-select.js';
import {
  collectFocusSentinels,
  focusSentinelSelectors,
  settleFocusSentinels,
} from './focus-sentinels.js';
import {
  collectTableCells,
  headerOnlyTableSelectors,
  settleHeaderOnlyTables,
} from './header-only-tables.js';
import {
  autoplayQuestionSelectors,
  collectAutoplayControls,
  settleAutoplayQuestions,
} from './autoplay-controls.js';
import {
  collectScrolledTexts,
  scrolledContrastSelectors,
  settleScrolledContrast,
} from './scrolled-contrast.js';

export { ENGINE_NAME };

/** Screenshot crops per page are capped to keep scans fast. */
const MAX_SCREENSHOTS = 10;

declare global {
  interface Window {
    axe?: { run(context: Document, options: RunOptions): Promise<AxeResults> };
  }
}

/**
 * Rewrites axe's selectors (`p:nth-child(3)`) to the shared selector convention
 * (`window.__clearA11y.selector`, `#id` when unique) so static findings line up with other
 * engines for dedupe, benchmark matching and pass records (ADR 0003). Targets inside shadow
 * roots or frames, and selectors that don't resolve to exactly one element, keep axe's form.
 * The original is kept in `evidence.data.axeSelector` when it differs.
 */
async function withSharedSelectors(page: Page, findings: Finding[]): Promise<Finding[]> {
  const plain = [...new Set(findings.map((f) => f.target.selector))].filter(
    (s) => !s.includes('>>>'),
  );
  if (!plain.length) return findings;
  await ensureHelpers(page);
  const shared = await page.evaluate(collectSharedSelectors, plain);
  return applySharedSelectors(findings, shared);
}

/**
 * Checks axe's label-in-name results against the text the page draws (icon fonts, clipped text,
 * one-letter symbols), so an icon-font ligature is not reported as a mismatch (#205).
 */
async function withRenderedLabels(page: Page, findings: Finding[]): Promise<Finding[]> {
  const selectors = labelMismatchSelectors(findings);
  if (!selectors.length) return findings;
  await ensureHelpers(page);
  const pieces = await page.evaluate(collectLabelPieces, selectors).catch(() => undefined);
  if (!pieces) return findings;
  const contexts = await page.evaluate(collectLabelContexts, selectors).catch(() => undefined);
  return refineLabelMismatches(
    findings,
    new Map(selectors.map((s, i) => [s, pieces[i] ?? null])),
    contexts ? new Map(selectors.map((s, i) => [s, contexts[i] ?? null])) : undefined,
  );
}

/**
 * Settles frames that share a name from what they load (ACT 4b1c6c): drops axe-core's
 * `frame-title-unique` question when they show the same content, and reports
 * `static/frame-same-name-different-content` when they don't (pages with two frames or more).
 * Then asks about each frame whose name shares no word with the page in it
 * (`static/frame-name-mismatch`).
 */
async function withFrameChecks(
  page: Page,
  findings: Finding[],
  ref: { url: string; state: string; viewport: string },
): Promise<Finding[]> {
  const selectors = frameTitleUniqueSelectors(findings);
  await ensureHelpers(page);
  const read = await page.evaluate(collectFrames, selectors).catch(() => undefined);
  if (!read || !read.frames.length) return findings;
  const refined =
    read.frames.length < 2
      ? findings
      : refineFrameFindings(
          findings,
          {
            frames: read.frames,
            targets: new Map(selectors.map((s, i) => [s, read.targets[i] ?? null])),
          },
          ref,
        );
  return [...refined, ...frameNameMismatchFindings(read.frames, ref)];
}

/**
 * Settles two kinds of axe question that open popups cause (#255):
 * - in a state the explorer opened, a contrast question about page content that the state's own
 *   popup is drawn over (the content is measured in the default state, where it is visible);
 * - an `aria-controls` question on an element with `aria-haspopup`, when every id it names exists
 *   and one of them has the role `aria-haspopup` promises.
 * When the page can't be read, the questions stay.
 */
async function withPopupQuestions(
  page: Page,
  findings: Finding[],
  state: string,
  triggerSelector: string | undefined,
): Promise<Finding[]> {
  const covered = popupOverlapSelectors(findings, state);
  const controls = controlsQuestionSelectors(findings);
  if (!covered.length && !controls.length) return findings;
  await ensureHelpers(page);
  let out = findings;
  if (covered.length) {
    const covers = await page
      .evaluate(collectPopupCovers, { selectors: covered, triggerSelector })
      .catch(() => undefined);
    if (covers)
      out = settlePopupOverlaps(out, new Map(covered.map((s, i) => [s, covers[i] ?? null])));
  }
  if (controls.length) {
    const reads = await page.evaluate(collectControls, controls).catch(() => undefined);
    if (reads)
      out = settleControlsQuestions(out, new Map(controls.map((s, i) => [s, reads[i] ?? null])));
  }
  return out;
}

/**
 * Settles axe's contrast questions about SVG text (#188): axe can't see behind text in an
 * `<svg>`, so it asks. When a solid colour is drawn behind the text and nothing else lies across
 * it, the contrast is measured from computed styles: text that meets 1.4.3 is dropped, and text
 * under the threshold keeps its question with the measurement. When the page can't be read, the
 * questions stay.
 */
async function withSvgText(page: Page, findings: Finding[]): Promise<Finding[]> {
  const selectors = svgTextQuestionSelectors(findings);
  if (!selectors.length) return findings;
  await ensureHelpers(page);
  const reads = await page.evaluate(collectSvgTexts, selectors).catch(() => undefined);
  if (!reads) return findings;
  return settleSvgTextQuestions(findings, new Map(selectors.map((s, i) => [s, reads[i] ?? null])));
}

/**
 * Settles axe's contrast questions about list-box selects (`<select multiple>`, `size` above 1):
 * the options lie over the select, so axe can't see behind it and asks on every page. The
 * options' computed colours are measured instead (#231). When the page can't be read, the
 * questions stay.
 */
async function withListboxSelects(page: Page, findings: Finding[]): Promise<Finding[]> {
  const selectors = listboxSelectQuestionSelectors(findings);
  if (!selectors.length) return findings;
  await ensureHelpers(page);
  const reads = await page.evaluate(collectListboxSelects, selectors).catch(() => undefined);
  if (!reads) return findings;
  return settleListboxSelectQuestions(
    findings,
    new Map(selectors.map((s, i) => [s, reads[i] ?? null])),
  );
}

/**
 * Settles axe questions that pages which pass the W3C ACT rules still get (#187), each from what
 * the page does or draws. When the page can't be read, the questions stay.
 * - `aria-hidden-focus`: every focusable element in the hidden container is a focus-trap sentinel
 *   that sends focus on to visible content (ACT 6cfa84).
 * - `th-has-data-cells`: the table has header cells and no data cell at all (ACT a25f45).
 * - `no-autoplay-audio`: the page gives a way to pause, stop or mute the media (ACT 80f0bf).
 * - `color-contrast`: text that starts out of view in a scrolling box is scrolled into view and
 *   measured (the GDS wide-page test). Scroll positions are put back.
 */
async function withPassingQuestions(page: Page, findings: Finding[]): Promise<Finding[]> {
  const sentinels = focusSentinelSelectors(findings);
  const tables = headerOnlyTableSelectors(findings);
  const media = autoplayQuestionSelectors(findings);
  const scrolled = scrolledContrastSelectors(findings);
  if (!sentinels.length && !tables.length && !media.length && !scrolled.length) return findings;
  await ensureHelpers(page);
  const zip = <T>(selectors: string[], reads: Array<T | null> | undefined) =>
    new Map(selectors.map((s, i) => [s, reads?.[i] ?? null]));
  let out = findings;
  if (sentinels.length) {
    const reads = await page.evaluate(collectFocusSentinels, sentinels).catch(() => undefined);
    out = settleFocusSentinels(out, zip(sentinels, reads));
  }
  if (tables.length) {
    const reads = await page.evaluate(collectTableCells, tables).catch(() => undefined);
    out = settleHeaderOnlyTables(out, zip(tables, reads));
  }
  if (media.length) {
    const reads = await page.evaluate(collectAutoplayControls, media).catch(() => undefined);
    out = settleAutoplayQuestions(out, zip(media, reads));
  }
  if (scrolled.length) {
    const reads = await page.evaluate(collectScrolledTexts, scrolled).catch(() => undefined);
    out = settleScrolledContrast(out, zip(scrolled, reads));
  }
  return out;
}

/**
 * Adds axe-core to the page. Evaluating the source through DevTools comes first: it adds no node
 * to the document (the Chrome extension scans the user's own tab and must not leave a script tag
 * behind, ADR 0027) and a page's Content-Security-Policy does not govern it. A script tag is the
 * fallback.
 */
async function injectAxe(page: PageContext['page']): Promise<void> {
  try {
    await page.evaluate(`${axe.source}\n;void 0`);
  } catch {
    await page.addScriptTag({ content: axe.source });
  }
  if (!(await page.evaluate(() => typeof window.axe !== 'undefined')))
    throw new Error('axe-core could not be added to the page');
}

/**
 * axe-core rules layer: fast, deterministic checks mapped to Clear A11Y findings.
 * axe violations become `violation`; axe "incomplete" results become `needs-review`. A few
 * checks of our own cover forms axe misses (`static/meta-viewport-zoom-blocked`) and colors set in
 * HTML without the other half of the pair (`static/color-without-background`, F24).
 */
export function createStaticEngine(): Engine {
  return {
    name: ENGINE_NAME,
    mutatesPage: false,
    async run(ctx: PageContext): Promise<Finding[]> {
      const hasAxe = await ctx.page.evaluate(() => typeof window.axe !== 'undefined');
      if (!hasAxe) await injectAxe(ctx.page);
      const options: RunOptions = {
        runOnly: { type: 'tag', values: AXE_TAGS },
        resultTypes: ['violations', 'incomplete'],
      };
      const results = await ctx.page.evaluate((opts) => window.axe!.run(document, opts), options);
      const page = { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name };
      const framed = await withFrameChecks(
        ctx.page,
        await withRenderedLabels(
          ctx.page,
          await withSharedSelectors(ctx.page, mapAxeResults(results, page)),
        ),
        page,
      );
      const findings = await withPassingQuestions(
        ctx.page,
        await withListboxSelects(
          ctx.page,
          await withSvgText(
            ctx.page,
            await withPopupQuestions(ctx.page, framed, ctx.state, ctx.stateMeta?.triggerSelector),
          ),
        ),
      );
      // Our own checks for what axe misses (static/meta-viewport-zoom-blocked,
      // static/color-without-background).
      await ensureHelpers(ctx.page);
      findings.push(
        ...metaViewportFindings(await ctx.page.evaluate(collectMetaViewports), page, findings),
      );
      const colors = await ctx.page.evaluate(collectColorAttributes).catch(() => undefined);
      if (colors) findings.push(...colorWithoutBackgroundFindings(colors, page));

      let shots = 0;
      for (const f of findings) {
        if (f.tier !== 'violation' || shots >= MAX_SCREENSHOTS || f.target.selector.includes('>>>'))
          continue;
        const screenshot = await captureElement(ctx, f.target.selector, f.ruleId.replace('/', '-'));
        if (screenshot) {
          f.evidence.screenshot = screenshot;
          shots++;
        }
      }
      return findings;
    },
  };
}
