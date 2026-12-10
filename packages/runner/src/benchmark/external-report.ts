import { compareSc, getSuccessCriterion, type Tier } from '@clear-a11y/core';
import { gapsToMarkdown } from './gaps.js';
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

/** Missed external issues grouped by primary success criterion, most frequent first. */
export function externalGaps(r: ExternalBenchmarkResult): GapRow[] {
  const rows = new Map<string, GapRow>();
  for (const m of r.overall.missed) {
    const sc = m.wcag[0] as string;
    const row = rows.get(sc) ?? {
      sc,
      title: scTitle(sc),
      missed: 0,
      expected: r.overall.bySc[sc]?.expected ?? 0,
      bySource: {},
      examples: [],
    };
    row.missed++;
    const src = sourceOf(m.page);
    row.bySource[src] = (row.bySource[src] ?? 0) + 1;
    if (row.examples.length < 3) row.examples.push(`${src}: ${m.description}`);
    rows.set(sc, row);
  }
  return [...rows.values()].sort((a, b) => b.missed - a.missed || compareSc(a.sc, b.sc));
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
