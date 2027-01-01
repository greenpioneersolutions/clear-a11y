import { isOwnPageState, type Engine, type PageContext } from '@clear-a11y/browser';
import type { ClearA11yConfig, Finding, Viewport } from '@clear-a11y/core';
import { ENGINE_NAME as AT_ENGINE } from '@clear-a11y/engine-at';
import type { CrossEngineStep } from './hover-links.js';
import { REFLOW_LAYOUT } from './tab-walk-zoom.js';

/**
 * Reading order at the narrow layout (#199 lead 2, 1.3.2 Meaningful Sequence). Sites often move
 * content around only at small widths (a `max-width` media query that reverses a row or places a
 * grid by area), and the default scan reads the page at one desktop viewport. This step lays the
 * page out at 320 × 256 CSS px, the size 1.4.10 Reflow names (and the width of a small phone),
 * and runs engine-at's own reading-order check there (`@clear-a11y/engine-at/reading-order`).
 * Engines never import each other, so the runner changes the layout and engine-at reads.
 *
 * - It runs once per page: in the default state, at the scan's first viewport, when that viewport
 *   is wider than 320 px and no scan viewport is 320 px wide or narrower (the scan itself then
 *   reads the narrow layout).
 * - A read-only pre-check on the loaded page skips pages whose style sheets have no width media
 *   or container query that sets a property able to move boxes (`order`, flex direction, grid
 *   placement, floats, positioning, transforms, `display`), and no inline script that reads the
 *   window size. Most pages lay out in the same order at any width and skip the extra load.
 * - Its findings are engine-at's `at/reading-order`, with the tier engine-at gives them
 *   (`needs-review`, `likely` for numbered steps), named after the narrow layout
 *   (`page.viewport` is `320px`), with the message and question saying it happens at 320 CSS px.
 * - After the scan, a narrow finding is dropped when the same container already has an
 *   `at/reading-order` finding for the same page and state at a scan viewport
 *   (`dropNarrowDuplicates`): the narrow layout only reports an order that differs there alone.
 *
 * `"at": { "narrowReadingOrder": false }` turns the step off; `"virtualScreenReader": false` does
 * too, because the check reads the page with the virtual screen reader.
 */

export const READING_ORDER_RULE_ID = 'at/reading-order';
/** `page.viewport` of the findings read at the narrow layout. */
export const NARROW_VIEWPORT_NAME = '320px';
/** 320 × 256 CSS px: the Tab walk's reflow layout (`REFLOW_LAYOUT`), 400% zoom of 1280 × 1024. */
export const NARROW_VIEWPORT: Viewport = { name: NARROW_VIEWPORT_NAME, ...REFLOW_LAYOUT };

/** The browser half, injectable for tests. */
export interface NarrowReadingOrderDeps {
  /** Read-only, on the loaded page: could a narrower layout change the order of boxes? */
  precheck(ctx: PageContext): Promise<boolean>;
  /** Runs `fn` with the page laid out at 320 × 256 and restores the scan viewport after. */
  inNarrowLayout<T>(ctx: PageContext, fn: () => Promise<T>): Promise<T | undefined>;
  /** engine-at's reading-order check on the page in `ctx` (`readReadingOrder`). */
  read(ctx: PageContext): Promise<Finding[]>;
  /** Clock for the pass's time, in ms. Default `Date.now`. */
  now?(): number;
}

/** `at.narrowReadingOrder` and `at.virtualScreenReader` leave the step on (the default). Pure. */
export function narrowReadingOrderOn(config: Pick<ClearA11yConfig, 'at'>): boolean {
  const at = (config.at ?? {}) as Record<string, unknown>;
  return at['narrowReadingOrder'] !== false && at['virtualScreenReader'] !== false;
}

/**
 * True for the default state at the scan's first viewport, when that viewport is wider than 320
 * px and no scan viewport is 320 px wide or narrower. Pure.
 */
export function narrowPassApplies(
  ctx: Pick<PageContext, 'state' | 'stateMeta' | 'viewport' | 'config' | 'flowStep'>,
): boolean {
  if (ctx.flowStep || !isOwnPageState(ctx)) return false;
  const viewports = ctx.config.viewports ?? [];
  const first = viewports[0];
  if (first && first.name !== ctx.viewport.name) return false;
  if (ctx.viewport.width <= NARROW_VIEWPORT.width) return false;
  return !viewports.some((v) => v.width <= NARROW_VIEWPORT.width);
}

/** The step runs when engine-at runs. */
export function narrowReadingOrderCheckEnabled(engines: readonly Pick<Engine, 'name'>[]): boolean {
  return engines.some((e) => e.name === AT_ENGINE);
}

const NARROW_PREFIX = 'At 320 CSS px wide (a small phone, or 400% zoom), and not at';

/**
 * A finding read at the narrow layout, said to be one: the message and question start with the
 * width, and `evidence.data.layout` records it and the scan viewport it came from. Pure: returns
 * a new finding.
 */
export function markNarrow(f: Finding, scan: Pick<Viewport, 'name' | 'width' | 'height'>): Finding {
  const where = `${NARROW_PREFIX} ${scan.width} px (${scan.name}):`;
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  return {
    ...f,
    message: `${where} ${lower(f.message)}`,
    ...(f.question ? { question: `${where} ${lower(f.question)}` } : {}),
    evidence: {
      ...f.evidence,
      data: {
        ...(f.evidence.data ?? {}),
        layout: {
          width: NARROW_VIEWPORT.width,
          height: NARROW_VIEWPORT.height,
          scanViewport: scan.name,
          scanWidth: scan.width,
        },
      },
    },
  };
}

/**
 * Drops each `at/reading-order` finding read at the narrow layout whose container (selector) has
 * an `at/reading-order` finding for the same page and state at another viewport: that container
 * is already asked about, so the narrow layout keeps only orders that differ there alone. Other
 * findings are kept in order. Pure.
 */
export function dropNarrowDuplicates(findings: readonly Finding[]): Finding[] {
  const key = (f: Finding) => JSON.stringify([f.page.url, f.page.state, f.target.selector]);
  const elsewhere = new Set(
    findings
      .filter((f) => f.ruleId === READING_ORDER_RULE_ID && f.page.viewport !== NARROW_VIEWPORT_NAME)
      .map(key),
  );
  if (!elsewhere.size) return [...findings];
  return findings.filter(
    (f) =>
      f.ruleId !== READING_ORDER_RULE_ID ||
      f.page.viewport !== NARROW_VIEWPORT_NAME ||
      !elsewhere.has(key(f)),
  );
}

/**
 * The step (see the top of this file). Runs on a fresh load of the page's default state at the
 * scan's first viewport when `precheck` says the layout could move boxes at 320 px; logs how long
 * the narrow read took. Its findings, errors and incomplete reports are engine-at's; a read that
 * fails or stops at `at.virtualMaxStops` is reported for `at/reading-order` on the page view the
 * step ran from.
 */
export function createNarrowReadingOrderCheck(deps: NarrowReadingOrderDeps): CrossEngineStep {
  const now = deps.now ?? Date.now;
  return {
    name: AT_ENGINE,
    mutatesPage: true,
    ruleIds: [READING_ORDER_RULE_ID],
    async worthRunning(ctx) {
      return narrowReadingOrderOn(ctx.config) && narrowPassApplies(ctx) && deps.precheck(ctx);
    },
    async run(ctx) {
      if (!narrowReadingOrderOn(ctx.config) || !narrowPassApplies(ctx)) return [];
      const started = now();
      const found = await deps.inNarrowLayout(ctx, () =>
        deps.read({ ...ctx, viewport: NARROW_VIEWPORT }),
      );
      const findings = (found ?? []).map((f) => markNarrow(f, ctx.viewport));
      ctx.log.info(
        `engine-at: reading order at ${NARROW_VIEWPORT.width} CSS px on ${ctx.url} took ${now() - started} ms (${findings.length} finding(s) before dedupe)`,
      );
      return findings;
    },
  };
}
