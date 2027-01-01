import type { BenchmarkResult, ExternalBenchmarkResult } from '@clear-a11y/runner';
import { compareSc } from '@clear-a11y/core';
import { historyLabel, percent, type BenchmarkFile, type HistoryEntry } from './bench-data.ts';
import { cell, prose } from './markdown.ts';
import { layerName, layerRank, type ScLookup } from './wcag.ts';

// The types and helpers that read bench-results/ live in bench-data.ts (no runtime workspace
// imports, so the README writer runs without a build). Re-exported for the existing callers.
export {
  historyLabel,
  isHistoryFile,
  type BenchmarkFile,
  type HistoryEntry,
  type PdfBenchmark,
  type RepoBenchmark,
} from './bench-data.ts';

interface Ratio {
  expected: number;
  matched: number;
  recall: number;
}

// The same formatter as the README block and the marketing pages (bench-data.ts), so the coverage
// page quotes every figure the same way: one decimal, and "100%" and "0%" whole (#218).
const pct = percent;

/** "97.4% (75/77)", "100% (5/5)". */
export const ratio = (matched: number, total: number, value: number) =>
  `${pct(value)} (${matched}/${total})`;

/** Precision of violation, or an explanation when there were no violation findings. */
export function precision(v: {
  truePositive: number;
  total: number;
  precision: number | null;
}): string {
  return v.precision === null
    ? 'n/a (no `violation` findings)'
    : ratio(v.truePositive, v.total, v.precision);
}

/** "62.5% (5/8)", or "n/a (0/0)" when there is nothing to divide. */
const ratioOrNa = (matched: number, total: number, value: number | null) =>
  value === null ? `n/a (${matched}/${total})` : ratio(matched, total, value);

/**
 * Rows for the reporting-only metrics (#187): precision of `likely` and `needs-review`, review
 * questions per page, instance recall and recall by issue type. Empty for results recorded before
 * they existed, so the page shows them from the first benchmark refresh that has them.
 */
export function reportingOnlyRows(r: BenchmarkFile): string[][] {
  const rows: string[][] = [];
  const t = r.precisionByTier;
  if (t) {
    rows.push(
      [
        'Precision of `likely` (reported, not gated)',
        ratioOrNa(t.likely.matched, t.likely.total, t.likely.precision),
      ],
      [
        'Precision of `needs-review` (reported, not gated)',
        ratioOrNa(t['needs-review'].matched, t['needs-review'].total, t['needs-review'].precision),
      ],
    );
  }
  const q = r.questionsPerPage;
  if (q)
    rows.push([
      'Review questions per page',
      `mean ${q.mean.toFixed(2)}, max ${q.max} (${q.questions} questions on ${q.pagesWithQuestions} of ${q.pages} pages)`,
    ]);
  const i = r.instanceRecall;
  if (i) rows.push(['Instance recall', ratioOrNa(i.matched, i.expected, i.recall)]);
  const k = r.issueTypeRecall;
  if (k) rows.push(['Recall by issue type', ratio(k.matched, k.expected, k.recall)]);
  return rows;
}

/** Signed change in percentage points ("+22.7 pts", "±0 pts"), or "–" for the first row. */
export function delta(current: number, previous: number | undefined): string {
  if (previous === undefined) return '–';
  const pts = Math.round((current - previous) * 1000) / 10;
  if (pts === 0) return '±0 pts';
  return `${pts > 0 ? '+' : '−'}${Math.abs(pts).toFixed(1)} pts`;
}

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

const byLayerRows = (byLayer: Record<string, Ratio>) =>
  Object.entries(byLayer)
    .sort(([a], [b]) => layerRank(a) - layerRank(b) || a.localeCompare(b))
    .map(([layer, r]) => [layerName(layer), pct(r.recall), `${r.matched}/${r.expected}`]);

/** Markdown for the benchmark section of "How coverage is measured". Deterministic for a given input. */
export function renderBenchmark(
  latest: BenchmarkFile,
  history: readonly HistoryEntry[],
  lookup: ScLookup,
): string {
  const out: string[] = [];
  out.push(
    `Latest run: ${latest.pages} fixture pages (${latest.correctPatternPages} of them correct-pattern pages), ${latest.expectedIssues} expected issues. Generated ${latest.generatedAt.slice(0, 10)} from \`bench-results/latest.json\`.`,
  );
  out.push(
    table(
      ['Metric', 'Value'],
      [
        ['Recall (any tier)', ratio(latest.matchedIssues, latest.expectedIssues, latest.recall)],
        ['Precision of `violation`', precision(latest.violation)],
        [
          'Findings',
          `${latest.findings.total} (violation ${latest.findings.byTier.violation}, likely ${latest.findings.byTier.likely}, needs-review ${latest.findings.byTier['needs-review']})`,
        ],
        ['Findings on correct-pattern pages (noise)', String(latest.correctPatternNoise.length)],
        ...reportingOnlyRows(latest),
      ],
    ),
  );

  out.push('### Recall by layer', 'The layer is the engine we expect to catch each issue.');
  out.push(table(['Layer', 'Recall', 'Matched / expected'], byLayerRows(latest.byLayer)));

  out.push(
    '### Which layer found the issues',
    'An issue can be found by more than one layer, so these numbers add up to more than the matched total. This shows what each layer adds on top of axe-core.',
  );
  out.push(
    table(
      ['Layer', 'Issues found'],
      Object.entries(latest.foundBy)
        .sort(([a], [b]) => layerRank(a) - layerRank(b) || a.localeCompare(b))
        .map(([layer, n]) => [layerName(layer), String(n)]),
    ),
  );

  out.push('### Recall by WCAG success criterion');
  out.push(
    table(
      ['Success criterion', 'Recall', 'Matched / expected'],
      Object.entries(latest.bySc)
        .sort(([a], [b]) => compareSc(a, b))
        .map(([sc, r]) => {
          const c = lookup(sc);
          return [
            c ? `[${sc} ${c.title}](${c.understanding})` : sc,
            pct(r.recall),
            `${r.matched}/${r.expected}`,
          ];
        }),
    ),
  );

  out.push('### Missed issues');
  out.push(
    latest.missed.length === 0
      ? 'None.'
      : latest.missed
          .map(
            (m) =>
              `- \`${m.page}\` (${m.wcag.join(', ')}, ${layerName(m.layer)}): ${prose(m.description)}`,
          )
          .join('\n'),
  );

  out.push('### Noise on correct-pattern pages');
  out.push(
    latest.correctPatternNoise.length === 0
      ? 'None.'
      : `${latest.correctPatternNoise.length} finding(s), none of them \`violation\`s:\n\n` +
          latest.correctPatternNoise
            .map((n) => `- \`${n.page}\`: \`${n.ruleId}\` (\`${n.tier}\`) on \`${n.selector}\``)
            .join('\n'),
  );

  if (latest.repo) {
    const r = latest.repo;
    out.push(
      '### Repo layer (source scanning)',
      `Scored separately on ${r.repos} sample repos in \`fixtures/repos/\` (${r.files} source files${r.stories ? `, ${r.stories} Storybook stories` : ''}), matched by file and line (±2 lines) plus success criterion.`,
    );
    out.push(
      table(
        ['Metric', 'Value'],
        [
          ['Recall (any tier)', ratio(r.matchedIssues, r.expectedIssues, r.recall)],
          ['Precision of `violation`', precision(r.violation)],
          ['Findings', String(r.findings.total)],
          [
            'Noise in correct-pattern files and stories',
            String((r.correctFileNoise ?? r.correctPatternNoise ?? []).length),
          ],
        ],
      ),
    );
  }

  if (latest.pdf) {
    const p = latest.pdf;
    out.push('### PDF layer (veraPDF)');
    if (p.skipped)
      out.push(
        `Not measured in this run: ${prose(p.skipped)}. The PDF layer needs veraPDF; see [PDF checks](/guides/pdf/).`,
      );
    else {
      out.push(
        `Scored separately on ${p.documents} fixture PDFs, found through links on fixture pages and validated with veraPDF's PDF/UA-1 profile, matched by PDF page (or the whole document) plus success criterion.`,
      );
      out.push(
        table(
          ['Metric', 'Value'],
          [
            ['Recall (any tier)', ratio(p.matchedIssues, p.expectedIssues, p.recall)],
            ['Precision of `violation`', precision(p.violation)],
            ['Findings', String(p.findings.total)],
            ['Noise in correct-pattern PDFs', String(p.correctPatternNoise.length)],
          ],
        ),
      );
    }
  }

  if (history.length > 0) {
    const sorted = [...history].sort((a, b) =>
      a.result.generatedAt.localeCompare(b.result.generatedAt),
    );
    out.push(
      '### Progression',
      'Each row is the benchmark at the end of a build wave, starting from axe-core alone. Recall rises as engines are added; the number of expected issues rises too, because each engine slice adds seeded barriers.',
    );
    out.push(
      table(
        ['Run', 'Recall', 'Change', 'Precision of `violation`', 'Noise'],
        sorted.map((h, i) => [
          historyLabel(h.name),
          ratio(h.result.matchedIssues, h.result.expectedIssues, h.result.recall),
          delta(h.result.recall, sorted[i - 1]?.result.recall),
          precision(h.result.violation),
          String(h.result.correctPatternNoise.length),
        ]),
      ),
    );
  }
  return out.join('\n\n');
}

const noiseCell = (r: BenchmarkResult) =>
  r.correctPatternPages === 0
    ? 'no passing pages'
    : `${r.correctPatternPagesWithNoise ?? 0} of ${r.correctPatternPages} pages`;

/**
 * Markdown for the external baseline on "How coverage is measured", from
 * `bench-results/external/latest.json`. Deterministic for a given input.
 */
export function renderExternalBenchmark(
  ext: ExternalBenchmarkResult | undefined,
  lookup: ScLookup,
): string {
  if (!ext)
    return 'The external benchmark has not been recorded yet. Run `pnpm nx run bench:run -- --suite=external`.';
  const o = ext.overall;
  const out: string[] = [];
  out.push(
    `Latest run: ${o.pages} pages from ${ext.sources.length} outside sources (${o.correctPatternPages} of them passing examples), ${o.expectedIssues} expected issues taken from each source's own published list. Generated ${ext.generatedAt.slice(0, 10)} from \`bench-results/external/latest.json\`. Scanned offline, with no AI.`,
  );
  out.push(
    table(
      [
        'Source',
        'Recall (any tier)',
        'Precision of `violation`',
        'Noise on passing pages',
        "Outside the source's scope",
        'Not scored',
      ],
      [
        ...ext.sources.map((s) => [
          `[${s.source.name}](${s.source.url})`,
          ratio(s.result.matchedIssues, s.result.expectedIssues, s.result.recall),
          precision(s.result.violation),
          noiseCell(s.result),
          String(s.result.outsideScope ?? 0),
          `${s.excluded} list items`,
        ]),
        [
          '**All external sources**',
          ratio(o.matchedIssues, o.expectedIssues, o.recall),
          precision(o.violation),
          noiseCell(o),
          String(o.outsideScope ?? 0),
          `${ext.sources.reduce((n, s) => n + s.excluded, 0)} list items`,
        ],
      ],
    ),
  );
  out.push(
    '### Recall by layer',
    'The layer comes from a fixed table by success criterion; "found by" is what actually caught each issue.',
  );
  out.push(table(['Layer', 'Recall', 'Matched / expected'], byLayerRows(o.byLayer)));
  out.push(
    table(
      ['Found by', 'Issues'],
      Object.entries(o.foundBy)
        .sort(([a], [b]) => layerRank(a) - layerRank(b) || a.localeCompare(b))
        .map(([layer, n]) => [layerName(layer), String(n)]),
    ),
  );
  out.push('### Recall by WCAG success criterion');
  out.push(
    table(
      ['Success criterion', 'Recall', 'Matched / expected'],
      Object.entries(o.bySc)
        .sort(([a], [b]) => compareSc(a, b))
        .map(([sc, r]) => {
          const c = lookup(sc);
          return [
            c ? `[${sc} ${c.title}](${c.understanding})` : sc,
            pct(r.recall),
            `${r.matched}/${r.expected}`,
          ];
        }),
    ),
  );
  return out.join('\n\n');
}
