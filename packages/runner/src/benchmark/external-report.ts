import { compareSc, getSuccessCriterion, type Tier } from '@clear-a11y/core';
import { PER_CRITERION_NOTE } from './criteria.js';
import { gapsToMarkdown } from './gaps.js';
import {
  groupsToMarkdown,
  recallByKindToMarkdown,
  tierHeadlineRows,
  tierMetricsToMarkdown,
} from './report.js';
import type { ExternalBenchmarkResult } from './external.js';
import type { BenchmarkResult } from './types.js';

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
const recall = (r: BenchmarkResult) => `${pct(r.recall)} (${r.matchedIssues}/${r.expectedIssues})`;
const precision = (r: BenchmarkResult) =>
  `${pct(r.violation.precision)} (${r.violation.truePositive}/${r.violation.total})`;
const passing = (r: BenchmarkResult) => r.correctPatternPages;
const noise = (r: BenchmarkResult) =>
  r.correctPatternPages === 0
    ? 'n/a (no passing pages)'
    : `${r.correctPatternPagesWithNoise ?? 0} of ${r.correctPatternPages} pages (${r.correctPatternNoise.length} findings)`;
const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');
const scTitle = (sc: string) => getSuccessCriterion(sc)?.title ?? '';
const sourceOf = (page: string) => page.slice(0, page.indexOf('/'));

/** Markdown summary of an external benchmark run (no timestamps inside tables). */
export function externalBenchmarkToMarkdown(r: ExternalBenchmarkResult): string {
  const o = r.overall;
  const lines: string[] = [];
  lines.push(`# Clear A11Y external benchmark${r.label ? `: ${r.label}` : ''}`, '');
  lines.push(
    `Generated ${r.generatedAt}. Test material we did not write: ${r.sources.length} source(s), ${o.pages} scored pages (${o.correctPatternPages} passing examples), ${o.expectedIssues} expected issues taken from each source's own published issue list. Scanned offline. Seeded results are reported separately (\`bench-results/latest.md\`).`,
    '',
  );
  lines.push(
    "| Source | Pages (passing) | Recall (any tier) | Precision of `violation` | Noise on passing pages | Findings outside the source's scope | Excluded list items |",
    '|---|---|---|---|---|---|---|',
  );
  for (const s of r.sources) {
    const x = s.result;
    lines.push(
      `| [${cell(s.source.name)}](${s.source.url}) | ${x.pages} (${passing(x)}) | ${recall(x)} | ${precision(x)} | ${noise(x)} | ${x.outsideScope ?? 0} | ${s.excluded} |`,
    );
  }
  lines.push(
    `| **All external sources** | ${o.pages} (${passing(o)}) | ${recall(o)} | ${precision(o)} | ${noise(o)} | ${o.outsideScope ?? 0} | ${r.sources.reduce((n, s) => n + s.excluded, 0)} |`,
    '',
  );
  lines.push(
    `Findings: ${o.findings.total} counted (violation ${o.findings.byTier.violation}, likely ${o.findings.byTier.likely}, needs-review ${o.findings.byTier['needs-review']}).`,
    '',
  );

  lines.push(
    '## Recall by expected layer',
    '',
    '| Layer | Recall | Matched / expected |',
    '|---|---|---|',
  );
  for (const [layer, v] of Object.entries(o.byLayer))
    lines.push(`| ${layer} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`);
  lines.push(
    '',
    '## Issues found, by the layer that found them',
    '',
    '| Layer | Issues |',
    '|---|---|',
  );
  for (const [layer, n] of Object.entries(o.foundBy)) lines.push(`| ${layer} | ${n} |`);
  if (!Object.keys(o.foundBy).length) lines.push('| (none) | 0 |');

  lines.push(
    '',
    '## Recall by WCAG success criterion',
    '',
    PER_CRITERION_NOTE,
    '',
    `| SC | Title | All sources | ${r.sources.map((s) => s.source.id).join(' | ')} |`,
    `|---|---|---|${r.sources.map(() => '---').join('|')}|`,
  );
  for (const [sc, v] of Object.entries(o.bySc)) {
    const per = r.sources.map((s) => {
      const x = s.result.bySc[sc];
      return x ? `${x.matched}/${x.expected}` : '–';
    });
    lines.push(
      `| ${sc} | ${scTitle(sc)} | ${pct(v.recall)} (${v.matched}/${v.expected}) | ${per.join(' | ')} |`,
    );
  }

  // Each source's page groups on their own (#187): W3C ACT objective and subjective rules.
  for (const s of r.sources)
    lines.push(...groupsToMarkdown(s.result, `Results by group: ${s.source.name}`));
  lines.push(...recallByKindToMarkdown(o));

  // Reporting-only metrics (#187), for all sources together.
  const extra = tierHeadlineRows(o);
  if (extra.length)
    lines.push(
      '',
      '## Reporting-only metrics (all sources)',
      '',
      '| Metric | Value |',
      '|---|---|',
      ...extra,
    );
  lines.push(...tierMetricsToMarkdown(o));

  const fp = groupByRule(o.falsePositives);
  if (fp.length) {
    lines.push('', '## False positives (`violation` that matches no expected issue), by rule', '');
    lines.push('| Rule | Findings | Pages |', '|---|---|---|');
    for (const g of fp) lines.push(`| ${g.ruleId} | ${g.count} | ${g.pages} |`);
  }
  const nz = groupByRule(o.correctPatternNoise);
  if (nz.length) {
    lines.push('', '## Noise on passing examples, by rule', '');
    lines.push('| Rule | Findings | Pages | Tiers |', '|---|---|---|---|');
    for (const g of nz)
      lines.push(`| ${g.ruleId} | ${g.count} | ${g.pages} | ${formatTiers(g.tiers)} |`);
  }
  lines.push('', '## Missed issues, by success criterion', '');
  lines.push(gapTable(r));
  lines.push('', '## Results by page', '');
  lines.push(pageTable(r));
  if (o.gaps) lines.push(...gapsToMarkdown(o.gaps));
  return lines.join('\n') + '\n';
}

interface RuleGroup {
  ruleId: string;
  count: number;
  pages: number;
  tiers: Partial<Record<Tier, number>>;
}

function groupByRule(
  items: ReadonlyArray<{ ruleId: string; page: string; tier: Tier }>,
): RuleGroup[] {
  const groups = new Map<
    string,
    { count: number; pages: Set<string>; tiers: Partial<Record<Tier, number>> }
  >();
  for (const i of items) {
    const g = groups.get(i.ruleId) ?? { count: 0, pages: new Set<string>(), tiers: {} };
    g.count++;
    g.pages.add(i.page);
    g.tiers[i.tier] = (g.tiers[i.tier] ?? 0) + 1;
    groups.set(i.ruleId, g);
  }
  return [...groups]
    .map(([ruleId, g]) => ({ ruleId, count: g.count, pages: g.pages.size, tiers: g.tiers }))
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId));
}

const formatTiers = (t: Partial<Record<Tier, number>>) =>
  (['violation', 'likely', 'needs-review'] as const)
    .filter((k) => t[k])
    .map((k) => `${k} ${t[k]}`)
    .join(', ');

export interface GapRow {
  sc: string;
  title: string;
  missed: number;
  expected: number;
  /** Missed count per source id. */
  bySource: Record<string, number>;
  /** Up to three missed issue descriptions, for the reader. */
  examples: string[];
}

/**
 * Missed external issues grouped by success criterion, most frequent first. An issue is missed under
 * a criterion it lists when no matching finding cites that criterion (rule in `criteria.ts`): a
 * missed issue counts under each of its criteria, and a matched one under the criteria its findings
 * don't cite. Each row's `missed` is that criterion's expected minus matched in `bySc`.
 */
export function externalGaps(r: ExternalBenchmarkResult): GapRow[] {
  const rows = new Map<string, GapRow>();
  const add = (sc: string, page: string, description: string) => {
    const row = rows.get(sc) ?? {
      sc,
      title: scTitle(sc),
      missed: 0,
      expected: r.overall.bySc[sc]?.expected ?? 0,
      bySource: {},
      examples: [],
    };
    row.missed++;
    const src = sourceOf(page);
    row.bySource[src] = (row.bySource[src] ?? 0) + 1;
    if (row.examples.length < 3) row.examples.push(`${src}: ${description}`);
    rows.set(sc, row);
  };
  for (const m of r.overall.missed)
    for (const sc of new Set(m.wcag)) add(sc, m.page, m.description);
  for (const m of r.overall.matched ?? [])
    for (const sc of m.uncited ?? []) add(sc, m.page, m.description);
  return [...rows.values()].sort((a, b) => b.missed - a.missed || compareSc(a.sc, b.sc));
}

export interface PageRow {
  page: string;
  expected: number;
  found: number;
  /** Rules whose findings matched an expected issue on the page. */
  rules: string[];
  /** Criteria of the page's missed issues. */
  missed: string[];
  /** Criteria that matched issues list but no matching finding cites. */
  uncited: string[];
}

/** Found and missed expected issues per external page, with the rules that earned each match. */
export function externalPages(r: ExternalBenchmarkResult): PageRow[] {
  const rows = new Map<string, PageRow>();
  const row = (page: string) => {
    const x = rows.get(page) ?? {
      page,
      expected: 0,
      found: 0,
      rules: [],
      missed: [],
      uncited: [],
    };
    rows.set(page, x);
    return x;
  };
  const addAll = (into: string[], items: readonly string[]) => {
    for (const i of items) if (!into.includes(i)) into.push(i);
  };
  for (const m of r.overall.matched ?? []) {
    const x = row(m.page);
    x.expected++;
    x.found++;
    addAll(x.rules, m.rules);
    addAll(x.uncited, m.uncited ?? []);
  }
  for (const m of r.overall.missed) {
    const x = row(m.page);
    x.expected++;
    addAll(x.missed, m.wcag);
  }
  return [...rows.values()]
    .map((x) => ({
      ...x,
      rules: [...x.rules].sort(),
      missed: [...x.missed].sort(compareSc),
      uncited: [...x.uncited].sort(compareSc),
    }))
    .sort((a, b) => a.page.localeCompare(b.page));
}

function pageTable(r: ExternalBenchmarkResult): string {
  if (!r.overall.matched)
    return 'Not recorded (this result predates per-page results). Run the benchmark again.';
  const pages = externalPages(r);
  if (!pages.length) return 'None.';
  const lines = [
    'Pages with expected issues. "Not cited" lists criteria of a found issue that no matching finding cites.',
    '',
    '| Page | Found / expected | Rules that matched | Missed criteria | Not cited |',
    '|---|---|---|---|---|',
  ];
  const list = (xs: readonly string[]) => (xs.length ? xs.join(', ') : '–');
  for (const p of pages)
    lines.push(
      `| \`${cell(p.page)}\` | ${p.found}/${p.expected} | ${list(p.rules)} | ${list(p.missed)} | ${list(p.uncited)} |`,
    );
  return lines.join('\n');
}

function gapTable(r: ExternalBenchmarkResult): string {
  const gaps = externalGaps(r);
  if (!gaps.length) return 'None.';
  const lines = [
    '| Rank | SC | Title | Missed / expected | By source | Examples |',
    '|---|---|---|---|---|---|',
  ];
  gaps.forEach((g, i) => {
    const by = Object.entries(g.bySource)
      .map(([s, n]) => `${s} ${n}`)
      .join(', ');
    const ex = g.examples
      .map((e) => cell(e.length > 140 ? `${e.slice(0, 137)}...` : e))
      .join('<br>');
    lines.push(`| ${i + 1} | ${g.sc} | ${g.title} | ${g.missed}/${g.expected} | ${by} | ${ex} |`);
  });
  return lines.join('\n');
}
