import { familyOfEngine, type IncompletePageReason, type ScanResult } from '@clear-a11y/core';
import type { BenchmarkGapEntry, BenchmarkGaps } from './types.js';

export interface GapTally {
  add(result: Pick<ScanResult, 'pages' | 'incompletePages'>): void;
  summary(): BenchmarkGaps;
}

const viewKey = (p: { url: string; state: string; viewport: string }) =>
  JSON.stringify([p.url, p.state, p.viewport]);

/**
 * Counts the gaps (`ScanResult.incompletePages`, ADR 0026) that scans report, so the benchmark can
 * say how often runs end up `partial`. Each scan's page views are counted on their own: the same
 * page view in two scans counts twice. It never touches scoring.
 */
export function createGapTally(): GapTally {
  let scans = 0;
  let scansPartial = 0;
  let pageViews = 0;
  let pageViewsWithGap = 0;
  let pageViewsPartial = 0;
  const rows = new Map<string, BenchmarkGapEntry>();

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
        const row = rows.get(rowKey);
        if (row) row.pageViews++;
        else
          rows.set(rowKey, {
            engine: e.engine,
            reason: e.reason satisfies IncompletePageReason,
            ...(e.ruleId ? { ruleId: e.ruleId } : {}),
            pageViews: 1,
          });
      }
      pageViewsWithGap += withGap.size;
      pageViewsPartial += partial.size;
      if (partial.size) scansPartial++;
    },
    summary() {
      const entries = [...rows.values()].sort(
        (a, b) =>
          b.pageViews - a.pageViews ||
          a.engine.localeCompare(b.engine) ||
          a.reason.localeCompare(b.reason) ||
          (a.ruleId ?? '').localeCompare(b.ruleId ?? ''),
      );
      return {
        scans,
        scansPartial,
        pageViews,
        pageViewsWithGap,
        pageViewsPartial,
        entries: entries.map((e) => ({ ...e })),
      };
    },
  };
}

const pct = (n: number, d: number) => (d === 0 ? '0.0%' : `${((n / d) * 100).toFixed(1)}%`);

/** The "Gaps (ADR 0026)" markdown section, as lines. Top 10 entries. */
export function gapsToMarkdown(g: BenchmarkGaps, heading = '##'): string[] {
  const lines = [
    '',
    `${heading} Gaps (ADR 0026)`,
    '',
    `${g.pageViewsWithGap} of ${g.pageViews} page views (${pct(g.pageViewsWithGap, g.pageViews)}) had a gap; ${g.pageViewsPartial} page views in ${g.scansPartial} of ${g.scans} scans would make a run partial.`,
  ];
  if (g.entries.length) {
    lines.push('', '| Engine | Reason | Rule | Page views |', '|---|---|---|---|');
    for (const e of g.entries.slice(0, 10))
      lines.push(`| ${e.engine} | ${e.reason} | ${e.ruleId ?? '(engine-wide)'} | ${e.pageViews} |`);
  }
  return lines;
}
