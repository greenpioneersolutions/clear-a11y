import { familyOfEngine, type IncompletePageReason, type ScanResult } from '@clear-a11y/core';
import type { BenchmarkGapEntry, BenchmarkGaps, BenchmarkGapView } from './types.js';

export interface GapTally {
  add(result: Pick<ScanResult, 'pages' | 'incompletePages'>): void;
  summary(): BenchmarkGaps;
}

export interface GapTallyOptions {
  /** Maps a scanned URL to the page's short name. Default: the URL itself. */
  pageOf?: (url: string) => string;
}

const viewKey = (p: { url: string; state: string; viewport: string }) =>
  JSON.stringify([p.url, p.state, p.viewport]);

/**
 * Counts the gaps (`ScanResult.incompletePages`, ADR 0026) that scans report, so the benchmark can
 * say how often runs end up `partial`. Each scan's page views are counted on their own: the same
 * page view in two scans counts twice. It never touches scoring.
 */
export function createGapTally(options: GapTallyOptions = {}): GapTally {
  const pageOf = options.pageOf ?? ((url: string) => url);
  let scans = 0;
  let scansPartial = 0;
  let pageViews = 0;
  let pageViewsWithGap = 0;
  let pageViewsPartial = 0;
  const rows = new Map<string, BenchmarkGapEntry & { views: BenchmarkGapView[] }>();

  return {
    add(result) {
      scans++;
      for (const page of result.pages) if (!page.error) pageViews += page.states.length;
      const withGap = new Set<string>();
      const partial = new Set<string>();
      const counted = new Set<string>();
      for (const e of result.incompletePages ?? []) {
        const view = viewKey(e);
        withGap.add(view);
        // Opt-in engines (pdf, ai, persona) don't make a run partial.
        if (familyOfEngine(e.engine) === undefined) partial.add(view);
        const key = JSON.stringify([view, e.engine, e.reason, e.ruleId ?? '']);
        if (counted.has(key)) continue;
        counted.add(key);
        const rowKey = JSON.stringify([e.engine, e.reason, e.ruleId ?? '']);
        const gapView = { page: pageOf(e.url), state: e.state, viewport: e.viewport };
        const row = rows.get(rowKey);
        if (row) {
          row.pageViews++;
          row.views.push(gapView);
        } else
          rows.set(rowKey, {
            engine: e.engine,
            reason: e.reason satisfies IncompletePageReason,
            ...(e.ruleId ? { ruleId: e.ruleId } : {}),
            pageViews: 1,
            views: [gapView],
          });
      }
      pageViewsWithGap += withGap.size;
      pageViewsPartial += partial.size;
      if (partial.size) scansPartial++;
    },
    summary() {
      return {
        scans,
        scansPartial,
        pageViews,
        pageViewsWithGap,
        pageViewsPartial,
        entries: sortEntries([...rows.values()]),
      };
    },
  };
}

/** Most page views first, then engine, reason and rule id; each row's views by page, state, viewport. */
function sortEntries(rows: readonly BenchmarkGapEntry[]): BenchmarkGapEntry[] {
  return [...rows]
    .sort(
      (a, b) =>
        b.pageViews - a.pageViews ||
        a.engine.localeCompare(b.engine) ||
        a.reason.localeCompare(b.reason) ||
        (a.ruleId ?? '').localeCompare(b.ruleId ?? ''),
    )
    .map((e) => ({
      ...e,
      views: [...(e.views ?? [])].sort(
        (a, b) =>
          a.page.localeCompare(b.page) ||
          a.state.localeCompare(b.state) ||
          a.viewport.localeCompare(b.viewport),
      ),
    }));
}

/**
 * Adds up the gap summaries of runs over disjoint page sets (the shards of a benchmark run), so the
 * result is what one tally over all their scans would have said. Counts are summed and rows with
 * the same engine, reason and rule id are joined, never averaged. Pure.
 */
export function mergeGaps(parts: readonly BenchmarkGaps[]): BenchmarkGaps {
  const rows = new Map<string, BenchmarkGapEntry>();
  for (const part of parts)
    for (const e of part.entries) {
      const key = JSON.stringify([e.engine, e.reason, e.ruleId ?? '']);
      const row = rows.get(key);
      if (row) {
        row.pageViews += e.pageViews;
        row.views = [...(row.views ?? []), ...(e.views ?? [])];
      } else rows.set(key, { ...e, views: [...(e.views ?? [])] });
    }
  const sum = (k: Exclude<keyof BenchmarkGaps, 'entries'>) => parts.reduce((n, p) => n + p[k], 0);
  return {
    scans: sum('scans'),
    scansPartial: sum('scansPartial'),
    pageViews: sum('pageViews'),
    pageViewsWithGap: sum('pageViewsWithGap'),
    pageViewsPartial: sum('pageViewsPartial'),
    entries: sortEntries([...rows.values()]),
  };
}

const pct = (n: number, d: number) => (d === 0 ? '0.0%' : `${((n / d) * 100).toFixed(1)}%`);

const MAX_VIEWS = 3;
const mdEscape = (s: string) => s.replaceAll('|', '\\|');

/** Up to 3 page views as `page` (state) @viewport, then "+N more". */
function viewsCell(views: BenchmarkGapView[]): string {
  const manyViewports = new Set(views.map((v) => v.viewport)).size > 1;
  const names = views.slice(0, MAX_VIEWS).map((v) => {
    const state = v.state === 'default' ? '' : ` (${v.state})`;
    const viewport = manyViewports ? ` @${v.viewport}` : '';
    return `\`${mdEscape(v.page.replaceAll('`', '%60'))}\`${mdEscape(state)}${mdEscape(viewport)}`;
  });
  const more = views.length - names.length;
  return names.join(', ') + (more > 0 ? ` +${more} more` : '');
}

/** The "Gaps (ADR 0026)" markdown section, as lines. Top 10 entries. */
export function gapsToMarkdown(g: BenchmarkGaps, heading = '##'): string[] {
  const lines = [
    '',
    `${heading} Gaps (ADR 0026)`,
    '',
    `${g.pageViewsWithGap} of ${g.pageViews} page views (${pct(g.pageViewsWithGap, g.pageViews)}) had a gap; ${g.pageViewsPartial} page views in ${g.scansPartial} of ${g.scans} scans would make a run partial.`,
  ];
  if (g.entries.length) {
    lines.push('', '| Engine | Reason | Rule | Page views | Examples |', '|---|---|---|---|---|');
    for (const e of g.entries.slice(0, 10))
      lines.push(
        `| ${e.engine} | ${e.reason} | ${e.ruleId ?? '(engine-wide)'} | ${e.pageViews} | ${viewsCell(e.views ?? [])} |`,
      );
  }
  return lines;
}
