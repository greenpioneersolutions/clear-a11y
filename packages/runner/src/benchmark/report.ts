import { getSuccessCriterion } from '@clear-a11y/core';
import { PER_CRITERION_NOTE } from './criteria.js';
import { gapsToMarkdown } from './gaps.js';
import { TIERS } from './tier-metrics.js';
import type { BenchmarkResult } from './types.js';

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** Markdown summary of a benchmark result (stable: no timestamps in tables). */
export function benchmarkToMarkdown(r: BenchmarkResult): string {
  const lines: string[] = [];
  lines.push(`# Clear A11Y benchmark${r.label ? `: ${r.label}` : ''}`, '');
  lines.push(
    `Generated ${r.generatedAt}. Fixture pages: ${r.pages} (${r.correctPatternPages} correct-pattern).`,
    '',
  );
  lines.push('| Metric | Value |', '|---|---|');
  lines.push(`| Recall (any tier) | ${pct(r.recall)} (${r.matchedIssues}/${r.expectedIssues}) |`);
  lines.push(
    `| Precision of \`violation\` | ${pct(r.violation.precision)} (${r.violation.truePositive}/${r.violation.total}) |`,
  );
  lines.push(
    `| Findings | ${r.findings.total} (violation ${r.findings.byTier.violation}, likely ${r.findings.byTier.likely}, needs-review ${r.findings.byTier['needs-review']}) |`,
  );
  lines.push(...tierHeadlineRows(r));
  lines.push(`| Noise on correct-pattern pages | ${r.correctPatternNoise.length} |`, '');

  lines.push(
    '## Recall by expected layer',
    '',
    '| Layer | Recall | Matched / expected |',
    '|---|---|---|',
  );
  for (const [layer, v] of Object.entries(r.byLayer))
    lines.push(`| ${layer} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`);
  lines.push(
    '',
    '## Issues found, by the layer that found them',
    '',
    '| Layer | Issues |',
    '|---|---|',
  );
  for (const [layer, n] of Object.entries(r.foundBy)) lines.push(`| ${layer} | ${n} |`);
  if (!Object.keys(r.foundBy).length) lines.push('| (none) | 0 |');

  lines.push(
    '',
    '## Recall by WCAG success criterion',
    '',
    PER_CRITERION_NOTE,
    '',
    '| SC | Title | Recall | Matched / expected |',
    '|---|---|---|---|',
  );
  for (const [sc, v] of Object.entries(r.bySc)) {
    lines.push(
      `| ${sc} | ${getSuccessCriterion(sc)?.title ?? ''} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
    );
  }

  lines.push(...tierMetricsToMarkdown(r));

  if (r.falsePositives.length) {
    lines.push('', '## False positives (violation tier)', '');
    for (const f of r.falsePositives)
      lines.push(`- \`${f.page}\` ${f.ruleId} on \`${f.selector}\`: ${f.message}`);
  }
  if (r.correctPatternNoise.length) {
    lines.push('', '## Findings on correct-pattern pages', '');
    for (const f of r.correctPatternNoise)
      lines.push(`- \`${f.page}\` ${f.ruleId} [${f.tier}] on \`${f.selector}\``);
  }
  if (r.unmatchedFindings?.length) lines.push(...unmatchedToMarkdown(r.unmatchedFindings));
  if (r.missed.length) {
    lines.push('', '## Missed issues', '');
    for (const m of r.missed)
      lines.push(`- \`${m.page}\` (${m.wcag.join(', ')}, ${m.layer}): ${m.description}`);
  }
  if (r.gaps) lines.push(...gapsToMarkdown(r.gaps));
  return lines.join('\n') + '\n';
}

const ratioCell = (matched: number, total: number, value: number | null) =>
  `${pct(value)} (${matched}/${total})`;

/**
 * Headline-table rows for the reporting-only metrics (#187): precision of `likely` and
 * `needs-review`, questions per page, instance recall and recall by issue type. Empty for results
 * recorded before they existed.
 */
export function tierHeadlineRows(r: BenchmarkResult): string[] {
  const rows: string[] = [];
  const t = r.precisionByTier;
  if (t) {
    rows.push(
      `| Precision of \`likely\` (reporting only) | ${ratioCell(t.likely.matched, t.likely.total, t.likely.precision)} |`,
      `| Precision of \`needs-review\` (reporting only) | ${ratioCell(t['needs-review'].matched, t['needs-review'].total, t['needs-review'].precision)} |`,
    );
  }
  const q = r.questionsPerPage;
  if (q)
    rows.push(
      `| Review questions per page | mean ${q.mean.toFixed(2)}, max ${q.max}${q.maxPage ? ` (\`${q.maxPage}\`)` : ''}; ${q.questions} on ${q.pagesWithQuestions} of ${q.pages} pages |`,
    );
  const i = r.instanceRecall;
  if (i)
    rows.push(
      `| Instance recall | ${ratioCell(i.matched, i.expected, i.recall)}${i.pageLevel ? `; ${i.pageLevel} page-level issues left out` : ''} |`,
    );
  const k = r.issueTypeRecall;
  if (k) rows.push(`| Recall by issue type | ${ratioCell(k.matched, k.expected, k.recall)} |`);
  return rows;
}

/** One-paragraph statement of what the tier metrics mean, for reports. */
export const TIER_PRECISION_NOTE =
  'Precision of a tier = findings of that tier that match an expected issue ÷ all findings of that tier; findings on correct-pattern pages count against it. For `likely` and `needs-review` it is a lower bound: an unmatched finding on a barrier page may be a real barrier with no expected entry yet (see "Unmatched findings"). These numbers are reported, not gated: no threshold fails CI yet.';

/**
 * "Precision by tier" section (#187): each tier's precision with its unmatched findings and noise,
 * then precision of each tier by success criterion. Empty for results recorded before it existed.
 */
export function tierMetricsToMarkdown(r: BenchmarkResult): string[] {
  const t = r.precisionByTier;
  if (!t) return [];
  const lines = [
    '',
    '## Precision by tier',
    '',
    TIER_PRECISION_NOTE,
    '',
    '| Tier | Precision | Matched / findings | Unmatched on barrier pages | On correct-pattern pages |',
    '|---|---|---|---|---|',
  ];
  for (const tier of TIERS) {
    const x = t[tier];
    lines.push(
      `| ${tier} | ${pct(x.precision)} | ${x.matched}/${x.total} | ${x.unmatched} | ${x.onCorrectPatternPages} |`,
    );
  }
  const bySc = r.precisionBySc;
  if (bySc && Object.keys(bySc).length) {
    lines.push(
      '',
      '### Precision by WCAG success criterion',
      '',
      'A finding counts under every criterion it cites. Each cell is precision (matched / findings); – means no findings of that tier.',
      '',
      '| SC | Title | violation | likely | needs-review |',
      '|---|---|---|---|---|',
    );
    for (const [sc, row] of Object.entries(bySc)) {
      const cells = TIERS.map((tier) => {
        const c = row[tier];
        return c ? ratioCell(c.matched, c.total, c.precision) : '–';
      });
      lines.push(`| ${sc} | ${getSuccessCriterion(sc)?.title ?? ''} | ${cells.join(' | ')} |`);
    }
  }
  return lines;
}

/**
 * "Unmatched findings" section: `likely` and `needs-review` findings on barrier pages that match no
 * expected issue, grouped by page, so a benchmark refresh can see what a rule reports beyond the
 * expected entries.
 */
function unmatchedToMarkdown(list: NonNullable<BenchmarkResult['unmatchedFindings']>): string[] {
  const lines = [
    '',
    '## Unmatched findings (likely and needs-review)',
    '',
    `${list.length} findings on pages with seeded barriers match no expected issue. They are not scored; add an expected entry when one is a real barrier.`,
    '',
  ];
  const byPage = new Map<string, typeof list>();
  for (const f of list) byPage.set(f.page, [...(byPage.get(f.page) ?? []), f]);
  for (const [page, findings] of byPage) {
    lines.push(`- \`${page}\``);
    for (const f of findings) {
      const state = f.state === 'default' ? '' : `, state \`${f.state}\``;
      lines.push(`  - ${f.ruleId} [${f.tier}] on \`${f.selector}\` (${f.wcag.join(', ')}${state})`);
    }
  }
  return lines;
}
