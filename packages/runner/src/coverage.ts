import {
  OPT_IN_FAMILIES,
  RUN_EVENT_SOURCES,
  type CoveragePage,
  type CoverageStatus,
  type CoverageSummary,
  type CoverageView,
  type OptInFamily,
  type PageViewKey,
  type RunEventSource,
  type ScanIndexEntry,
} from '@clear-a11y/core';
import { pageKey } from './analytics/page-hash.js';

/** Scans older than this many days make a page view `stale` unless `maxAgeDays` says otherwise. */
export const DEFAULT_COVERAGE_MAX_AGE_DAYS = 30;

const DAY_MS = 86_400_000;

export interface CoverageOptions {
  /** Configured viewport names, in order (`config.viewports[].name`). */
  viewports: readonly string[];
  /** The time to measure scan age against. */
  now: Date;
  /** Scans older than this many days count as stale. Default 30. */
  maxAgeDays?: number;
}

export interface CoverageResult {
  summary: CoverageSummary;
  pages: CoveragePage[];
}

/** One index entry listing one page view. */
interface Touch {
  entry: ScanIndexEntry;
  /** Position in the index (file order), to break ties between equal `finishedAt` times. */
  order: number;
  time: number;
  listed: 'pages' | 'incomplete';
}

/** Identity of a page, whatever its state and viewport: origin and path (`pageKey` rules). */
const pageIdOf = (url: string): string => pageKey(url, '', '');

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const newer = (a: Touch, b: Touch): boolean =>
  a.time > b.time || (a.time === b.time && a.order > b.order);

/** `default` first, then the other states sorted. */
const orderStates = (states: Iterable<string>): string[] =>
  [...new Set(states)].sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : compare(a, b)));

function statusOf(touches: readonly Touch[], newest: Touch, cutoff: number): CoverageStatus {
  if (newest.listed === 'incomplete') return 'partial';
  const full = touches.filter((t) => t.listed === 'pages' && t.entry.narrowed !== 'engines');
  if (full.some((t) => t.time >= cutoff)) return 'covered';
  if (full.length > 0) return 'stale';
  return 'partial';
}

function viewOf(
  page: string,
  state: string,
  viewport: string,
  touches: readonly Touch[],
  cutoff: number,
): CoverageView {
  const base = { url: page, state, viewport };
  const newest = touches.reduce<Touch | undefined>(
    (best, t) => (!best || newer(t, best) ? t : best),
    undefined,
  );
  if (!newest) return { ...base, status: 'not-scanned', sources: [], optIn: [] };
  const sources = new Set<RunEventSource>(touches.map((t) => t.entry.source));
  const optIn = new Set<OptInFamily>(
    touches.filter((t) => t.listed === 'pages').flatMap((t) => t.entry.optIn),
  );
  return {
    ...base,
    status: statusOf(touches, newest, cutoff),
    sources: RUN_EVENT_SOURCES.filter((s) => sources.has(s)),
    optIn: OPT_IN_FAMILIES.filter((f) => optIn.has(f)),
    lastScannedAt: newest.entry.finishedAt,
    report: newest.entry.report,
  };
}

/**
 * The coverage map (RFC 0002) of `pages` from the scan index `entries`. Pure: no I/O, no clock.
 *
 * Page views are each page × each viewport × the states known for that page: `default`, plus every
 * state an index entry recorded on it. Pages and page views are matched to entries by `pageKey`
 * (origin and path; query and fragment are ignored), and a page listed twice that way counts once.
 * Only URL-target entries count; repo and app entries are ignored.
 *
 * Each page view gets one status, from the entries that list it (in `pages` or `incomplete`):
 * - `partial` when the newest of them lists it in `incomplete`;
 * - else `covered` when one listed it in `pages` within `maxAgeDays` and was narrowed at most to
 *   pages (all engines ran);
 * - else `stale` when only older such entries did;
 * - else `partial` (only engine-narrowed scans listed it);
 * - `not-scanned` when no entry lists it.
 * Ties on `finishedAt` go to the later line of the index. Every entry point counts, the extension
 * included. Pages are sorted by `pageKey`.
 */
export function computeCoverage(
  pages: readonly string[],
  entries: readonly ScanIndexEntry[],
  options: CoverageOptions,
): CoverageResult {
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_COVERAGE_MAX_AGE_DAYS;
  const cutoff = options.now.getTime() - maxAgeDays * DAY_MS;
  const viewports = [...new Set(options.viewports)];

  const touches = new Map<string, Touch[]>();
  const states = new Map<string, Set<string>>();
  entries.forEach((entry, order) => {
    if (entry.target !== 'url') return;
    const parsed = Date.parse(entry.finishedAt);
    const time = Number.isNaN(parsed) ? -Infinity : parsed;
    const seen = new Set<string>();
    const add = (view: PageViewKey, listed: Touch['listed']) => {
      const key = pageKey(view.url, view.state, view.viewport);
      // One touch per entry and page view; `pages` is read first, so covered wins.
      if (seen.has(key)) return;
      seen.add(key);
      const id = pageIdOf(view.url);
      states.set(id, (states.get(id) ?? new Set()).add(view.state));
      const touch = { entry, order, time, listed };
      const list = touches.get(key);
      if (list) list.push(touch);
      else touches.set(key, [touch]);
    };
    for (const view of entry.pages) add(view, 'pages');
    for (const view of entry.incomplete ?? []) add(view, 'incomplete');
  });

  const unique = new Map<string, string>();
  for (const page of pages) {
    const id = pageIdOf(page);
    if (!unique.has(id)) unique.set(id, page);
  }

  const summary: CoverageSummary = {
    pages: 0,
    views: 0,
    covered: 0,
    partial: 0,
    stale: 0,
    'not-scanned': 0,
  };
  const out: CoveragePage[] = [];
  for (const [id, page] of [...unique.entries()].sort(([a], [b]) => compare(a, b))) {
    const views: CoverageView[] = [];
    for (const viewport of viewports) {
      for (const state of orderStates(['default', ...(states.get(id) ?? [])])) {
        const view = viewOf(
          page,
          state,
          viewport,
          touches.get(pageKey(page, state, viewport)) ?? [],
          cutoff,
        );
        summary[view.status]++;
        views.push(view);
      }
    }
    summary.pages++;
    summary.views += views.length;
    out.push({ url: page, views });
  }
  return { summary, pages: out };
}

/**
 * The distinct page URLs of the URL-target entries in the index (`coverage --no-discover`), on
 * `site`'s origin only, in index order. The first URL seen for each `pageKey` is kept.
 */
export function pagesInIndex(entries: readonly ScanIndexEntry[], site: string): string[] {
  const origin = new URL(site).origin;
  const found = new Map<string, string>();
  for (const entry of entries) {
    if (entry.target !== 'url') continue;
    for (const view of [...entry.pages, ...(entry.incomplete ?? [])]) {
      let viewOrigin: string;
      try {
        viewOrigin = new URL(view.url).origin;
      } catch {
        continue;
      }
      const id = pageIdOf(view.url);
      if (viewOrigin === origin && !found.has(id)) found.set(id, view.url);
    }
  }
  return [...found.values()];
}
