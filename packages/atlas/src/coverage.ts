import {
  OPT_IN_FAMILIES,
  RUN_EVENT_SOURCES,
  type CoverageStatus,
  type CoverageSummary,
  type CoverageView,
  type OptInFamily,
  type RunEventSource,
  type ScanIndexNarrowing,
} from '@clear-a11y/core';
import type { SnapshotCoverage } from './prepare.js';

/**
 * Page-view coverage for the site map (RFC 0003, delivery step 4), computed from Atlas's own
 * snapshots with the same rules as the coverage map's `computeCoverage` (RFC 0002, in runner).
 * Atlas doesn't import runner: it must not depend on the browser stack. Pure: no I/O, no clock.
 *
 * A page view is a normalized URL × viewport × state. Its "touches" are the stored snapshots of
 * that page view, one per scan. A `covered` snapshot counts as the scan's index entry listing it in
 * `pages`; `incomplete`, `not-loaded` and `scanned` count as listing it in `incomplete`. `scanned`
 * means the scan had no index entry (an imported report folder) or its entry didn't list the page
 * view, so nothing proves every engine finished there: an honest `partial`.
 */

/**
 * Scans older than this many days make a page view `stale`, unless the site sets its own maximum
 * age (RFC 0003). The local coverage map (`clear-a11y coverage`, RFC 0002) defaults to 30 days;
 * Atlas keeps a team's whole history, so it defaults to 90.
 */
export const DEFAULT_SITE_MAX_AGE_DAYS = 90;
/** The range a site's maximum age may be set to, in whole days. */
export const MIN_SITE_MAX_AGE_DAYS = 1;
export const MAX_SITE_MAX_AGE_DAYS = 3650;

/**
 * The viewport a page gets when its site was never scanned at any viewport (every page came from
 * discovery). `desktop` is the first viewport of the default config.
 */
export const FALLBACK_VIEWPORT = 'desktop';

const DAY_MS = 86_400_000;

/** The index-entry value that means the scan ran only some engines (`entry.narrowed`). */
const ENGINE_NARROWED: ScanIndexNarrowing = 'engines';

/** One stored snapshot of a page view: one scan touching it. */
export interface CoverageTouch {
  scanId: string;
  /** When the scan finished (ISO 8601). */
  finishedAt: string;
  /** When Atlas received it (ISO 8601): breaks ties between equal `finishedAt` times. */
  receivedAt: string;
  coverage: SnapshotCoverage;
  /** The scan's index entry `narrowed` value (`engines` or `pages`), if any. */
  narrowed?: string;
  /** The scan's entry point (`cli`, `extension`, …). Absent for scans without an index entry. */
  source?: string;
  /** Opt-in families the scan finished. */
  optIn: readonly string[];
}

/** A touch of one page at a known viewport and state. */
export interface PageViewTouch extends CoverageTouch {
  viewport: string;
  state: string;
}

/** Where the scan's index entry would have listed the page view. */
export const listedIn = (coverage: SnapshotCoverage): 'pages' | 'incomplete' =>
  coverage === 'covered' ? 'pages' : 'incomplete';

const timeOf = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Orders touches oldest first: by `finishedAt`, then `receivedAt`, then scan id (Atlas has no index
 * order to fall back on). Positive when `a` is newer.
 */
export function compareTouches(a: CoverageTouch, b: CoverageTouch): number {
  const fa = timeOf(a.finishedAt);
  const fb = timeOf(b.finishedAt);
  if (fa !== fb) return fa > fb ? 1 : -1;
  const ra = timeOf(a.receivedAt);
  const rb = timeOf(b.receivedAt);
  if (ra !== rb) return ra > rb ? 1 : -1;
  return compare(a.scanId, b.scanId);
}

/** The newest touch (`compareTouches`), or undefined when there are none. */
export function newestTouch<T extends CoverageTouch>(touches: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const t of touches) if (!best || compareTouches(t, best) > 0) best = t;
  return best;
}

/** The time (ms) before which a scan counts as stale. */
export const coverageCutoff = (now: Date, maxAgeDays: number): number =>
  now.getTime() - maxAgeDays * DAY_MS;

/**
 * The status of one page view from its touches (RFC 0002's rules):
 * - `not-scanned` when there are none;
 * - `partial` when the newest lists it in `incomplete`;
 * - else `covered` when a touch listed in `pages`, from a scan not narrowed to some engines,
 *   finished at or after `cutoffMs`;
 * - else `stale` when only older such touches exist;
 * - else `partial` (only engine-narrowed scans covered it).
 */
export function viewStatus(touches: readonly CoverageTouch[], cutoffMs: number): CoverageStatus {
  const newest = newestTouch(touches);
  if (!newest) return 'not-scanned';
  if (listedIn(newest.coverage) === 'incomplete') return 'partial';
  const full = touches.filter(
    (t) => listedIn(t.coverage) === 'pages' && t.narrowed !== ENGINE_NARROWED,
  );
  if (full.some((t) => timeOf(t.finishedAt) >= cutoffMs)) return 'covered';
  if (full.length > 0) return 'stale';
  return 'partial';
}

const isSource = (s: string | undefined): s is RunEventSource =>
  s !== undefined && (RUN_EVENT_SOURCES as readonly string[]).includes(s);

/**
 * One page view in core's `CoverageView` shape. `sources` lists the entry points of every touch
 * (scans without an index entry have none), in `RUN_EVENT_SOURCES` order; `optIn` the opt-in
 * families of the touches listed in `pages`, in `OPT_IN_FAMILIES` order. `report` and
 * `representedBy` are never set: Atlas keeps reports by scan, and has no page sample.
 */
export function coverageView(
  url: string,
  state: string,
  viewport: string,
  touches: readonly CoverageTouch[],
  cutoffMs: number,
): CoverageView {
  const base = { url, state, viewport };
  const newest = newestTouch(touches);
  if (!newest) return { ...base, status: 'not-scanned', sources: [], optIn: [] };
  const sources = new Set<string>();
  for (const t of touches) if (isSource(t.source)) sources.add(t.source);
  const optIn = new Set<string>(
    touches.filter((t) => listedIn(t.coverage) === 'pages').flatMap((t) => t.optIn),
  );
  return {
    ...base,
    status: viewStatus(touches, cutoffMs),
    sources: RUN_EVENT_SOURCES.filter((s) => sources.has(s)),
    optIn: OPT_IN_FAMILIES.filter((f: OptInFamily) => optIn.has(f)),
    lastScannedAt: newest.finishedAt,
  };
}

/** `default` first, then the other states sorted, each once. */
export const orderStates = (states: Iterable<string>): string[] =>
  [...new Set(states)].sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : compare(a, b)));

/**
 * Every page view of one page, in viewport order (sorted), `default` state first. The page gets
 * each of `viewports` (every viewport seen anywhere on the site, plus any its own touches have) ×
 * `default` and every state seen on the page. With no viewport at all (the site was never scanned)
 * it gets a single `default` view at `FALLBACK_VIEWPORT`.
 */
export function pageCoverageViews(
  url: string,
  touches: readonly PageViewTouch[],
  viewports: readonly string[],
  cutoffMs: number,
): CoverageView[] {
  const allViewports = [...new Set([...viewports, ...touches.map((t) => t.viewport)])].sort(
    compare,
  );
  if (allViewports.length === 0) allViewports.push(FALLBACK_VIEWPORT);
  const states = orderStates(['default', ...touches.map((t) => t.state)]);
  const byView = new Map<string, PageViewTouch[]>();
  for (const t of touches) {
    const key = JSON.stringify([t.viewport, t.state]);
    const list = byView.get(key);
    if (list) list.push(t);
    else byView.set(key, [t]);
  }
  const views: CoverageView[] = [];
  for (const viewport of allViewports)
    for (const state of states)
      views.push(
        coverageView(
          url,
          state,
          viewport,
          byView.get(JSON.stringify([viewport, state])) ?? [],
          cutoffMs,
        ),
      );
  return views;
}

/** Counts pages, page views and page views by status, as the coverage map's summary does. */
export function summarizeCoverage(
  pages: readonly { views: readonly CoverageView[] }[],
): CoverageSummary {
  const summary: CoverageSummary = {
    pages: 0,
    views: 0,
    covered: 0,
    partial: 0,
    stale: 0,
    'not-scanned': 0,
  };
  for (const page of pages) {
    summary.pages++;
    summary.views += page.views.length;
    for (const view of page.views) summary[view.status]++;
  }
  return summary;
}
