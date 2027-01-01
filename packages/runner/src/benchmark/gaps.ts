import {
  familyOfEngine,
  isGapReason,
  type IncompletePageReason,
  type ScanResult,
} from '@clear-a11y/core';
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
 * page view in two scans counts twice. Entries whose reason is not a gap (`too-little-text`,
 * `isGapReason`) are counted apart, by rule, and nowhere else (ADR 0026 Amendment 1). It never
 * touches scoring.
 */
export function createGapTally(options: GapTallyOptions = {}): GapTally {
  const pageOf = options.pageOf ?? ((url: string) => url);
  let scans = 0;
  let scansPartial = 0;
  let pageViews = 0;
  let pageViewsWithGap = 0;
  let pageViewsPartial = 0;
  let pageViewsPartialRuleOnly = 0;
  let pageViewsTooLittleText = 0;
  const tooLittleTextByRule: Record<string, number> = {};
  const partialByReason: Partial<Record<IncompletePageReason, number>> = {};
  const partialByEngine: Record<string, number> = {};
  const rows = new Map<string, BenchmarkGapEntry & { views: BenchmarkGapView[] }>();

  return {
    add(result) {
      scans++;
      for (const page of result.pages) if (!page.error) pageViews += page.states.length;
      const withGap = new Set<string>();
      // Each partial page view with the reasons and engines of its default-engine gaps, and
      // whether one of them was engine-wide.
      const partial = new Map<
        string,
        { reasons: Set<IncompletePageReason>; engines: Set<string>; engineWide: boolean }
      >();
      const counted = new Set<string>();
      // Each page view with too little text for some rules, and those rules (engine-wide: the engine).
      const tooLittleText = new Map<string, Set<string>>();
      for (const e of result.incompletePages ?? []) {
        const view = viewKey(e);
        if (!isGapReason(e.reason)) {
          const rules = tooLittleText.get(view) ?? new Set<string>();
          rules.add(e.ruleId ?? e.engine);
          tooLittleText.set(view, rules);
          continue;
        }
        withGap.add(view);
        // Opt-in engines (pdf, ai, persona, ocr) don't make a run partial.
        if (familyOfEngine(e.engine) === undefined) {
          const p = partial.get(view) ?? {
            reasons: new Set(),
            engines: new Set(),
            engineWide: false,
          };
          p.reasons.add(e.reason);
          p.engines.add(e.engine);
          if (!e.ruleId) p.engineWide = true;
          partial.set(view, p);
        }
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
      for (const p of partial.values()) {
        for (const r of p.reasons) partialByReason[r] = (partialByReason[r] ?? 0) + 1;
        for (const en of p.engines) partialByEngine[en] = (partialByEngine[en] ?? 0) + 1;
        if (!p.engineWide) pageViewsPartialRuleOnly++;
      }
      pageViewsTooLittleText += tooLittleText.size;
      for (const rules of tooLittleText.values())
        for (const r of rules) tooLittleTextByRule[r] = (tooLittleTextByRule[r] ?? 0) + 1;
    },
    summary() {
      return {
        scans,
        scansPartial,
        pageViews,
        pageViewsWithGap,
        pageViewsPartial,
        partialByReason: sortCounts(partialByReason),
        partialByEngine: sortCounts(partialByEngine),
        pageViewsPartialRuleOnly,
        pageViewsTooLittleText,
        tooLittleTextByRule: sortCounts(tooLittleTextByRule),
        entries: sortEntries([...rows.values()]),
      };
    },
  };
}

/** A count map with the biggest count first, then by key, so reports and JSON are stable. */
function sortCounts<T extends Partial<Record<string, number>>>(m: T): T {
  return Object.fromEntries(
    Object.entries(m).sort(([a, x = 0], [b, y = 0]) => y - x || a.localeCompare(b)),
  ) as T;
}

/** Adds up count maps; undefined when every part lacks the map (results recorded before it). */
function sumCounts<T extends Partial<Record<string, number>>>(
  maps: ReadonlyArray<T | undefined>,
): T | undefined {
  if (maps.every((m) => m === undefined)) return undefined;
  const out: Record<string, number> = {};
  for (const m of maps)
    for (const [k, n = 0] of Object.entries(m ?? {})) out[k] = (out[k] ?? 0) + n;
  return sortCounts(out) as T;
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
  const sum = (
    k: 'scans' | 'scansPartial' | 'pageViews' | 'pageViewsWithGap' | 'pageViewsPartial',
  ) => parts.reduce((n, p) => n + p[k], 0);
  const partialByReason = sumCounts(parts.map((p) => p.partialByReason));
  const partialByEngine = sumCounts(parts.map((p) => p.partialByEngine));
  const ruleOnly = parts.some((p) => p.pageViewsPartialRuleOnly !== undefined)
    ? parts.reduce((n, p) => n + (p.pageViewsPartialRuleOnly ?? 0), 0)
    : undefined;
  const tooLittleText = parts.some((p) => p.pageViewsTooLittleText !== undefined)
    ? parts.reduce((n, p) => n + (p.pageViewsTooLittleText ?? 0), 0)
    : undefined;
  const tooLittleTextByRule = sumCounts(parts.map((p) => p.tooLittleTextByRule));
  return {
    scans: sum('scans'),
    scansPartial: sum('scansPartial'),
    pageViews: sum('pageViews'),
    pageViewsWithGap: sum('pageViewsWithGap'),
    pageViewsPartial: sum('pageViewsPartial'),
    ...(partialByReason ? { partialByReason } : {}),
    ...(partialByEngine ? { partialByEngine } : {}),
    ...(ruleOnly !== undefined ? { pageViewsPartialRuleOnly: ruleOnly } : {}),
    ...(tooLittleText !== undefined ? { pageViewsTooLittleText: tooLittleText } : {}),
    ...(tooLittleTextByRule ? { tooLittleTextByRule } : {}),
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

const countsCell = (m: Partial<Record<string, number>>) =>
  Object.entries(m)
    .map(([k, n]) => `${mdEscape(k)} ${n}`)
    .join(', ');

/**
 * What makes the partial page views partial: by reason, by engine, and how many left only named
 * rules unchecked. Empty when nothing is partial or the result predates the breakdown.
 */
function partialBreakdown(g: BenchmarkGaps): string[] {
  if (!g.pageViewsPartial || !g.partialByReason || !g.partialByEngine) return [];
  const lines = [
    '',
    `Page views that would make a run partial, by reason: ${countsCell(g.partialByReason)}; by engine: ${countsCell(g.partialByEngine)}. A page view with gaps of two reasons or engines counts under each.`,
  ];
  if (g.pageViewsPartialRuleOnly !== undefined) {
    const engineWide = g.pageViewsPartial - g.pageViewsPartialRuleOnly;
    lines.push(
      '',
      `${g.pageViewsPartialRuleOnly} of the ${g.pageViewsPartial} left only named rules unchecked (every other check finished); ${engineWide} left a whole engine's checks unchecked.`,
    );
  }
  return lines;
}

/**
 * The page views a rule had too little text to judge, on their own line: not gaps, so not in the
 * headline or the rows (ADR 0026 Amendment 1). Empty when there are none or the result predates it.
 */
function tooLittleTextLine(g: BenchmarkGaps): string[] {
  if (!g.pageViewsTooLittleText) return [];
  const byRule = g.tooLittleTextByRule ? ` (by rule: ${countsCell(g.tooLittleTextByRule)})` : '';
  return [
    '',
    `Too little text: ${g.pageViewsTooLittleText} page views had too little text for a rule to judge${byRule}. Not counted as gaps: they don't make a run partial.`,
  ];
}

/** The "Gaps (ADR 0026)" markdown section, as lines. Top 10 entries. */
export function gapsToMarkdown(g: BenchmarkGaps, heading = '##'): string[] {
  const lines = [
    '',
    `${heading} Gaps (ADR 0026)`,
    '',
    `${g.pageViewsWithGap} of ${g.pageViews} page views (${pct(g.pageViewsWithGap, g.pageViews)}) had a gap; ${g.pageViewsPartial} page views in ${g.scansPartial} of ${g.scans} scans would make a run partial.`,
    ...partialBreakdown(g),
    ...tooLittleTextLine(g),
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
