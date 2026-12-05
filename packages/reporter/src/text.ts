import {
  compareTiers,
  getSuccessCriterion,
  recommendationOf,
  recommendationText,
  type ScanResult,
} from '@clear-a11y/core';
import {
  previousLabel,
  RETEST_LABEL,
  RETEST_MARK,
  RETEST_ORDER,
  retestHeadline,
} from './retest/labels.js';

/** The "Since your last report" block for terminals: counts, then every item that needs work. */
export function retestText(result: ScanResult): string[] {
  const r = result.retest;
  if (!r) return [];
  const lines = [
    'SINCE YOUR LAST REPORT',
    `  ${retestHeadline(r)} Compared with ${previousLabel(r)}.`,
    ...RETEST_ORDER.map((s) => `  ${RETEST_MARK[s]} ${RETEST_LABEL[s]}: ${r.counts[s] ?? 0}`),
  ];
  const order = (s: (typeof RETEST_ORDER)[number]) => RETEST_ORDER.indexOf(s);
  for (const i of [...r.items].sort((a, b) => order(a.status) - order(b.status)))
    lines.push(
      `  ${RETEST_MARK[i.status]} ${RETEST_LABEL[i.status].padEnd(20)} ${i.previous.ruleId}  ${i.previous.target.selector}`,
      `      ${i.note}`,
      ...(i.question ? [`      Question: ${i.question}`] : []),
    );
  lines.push(`  New since your last report: ${r.newFindingIds.length}`, '');
  return lines;
}

/** Short human summary for terminals. */
export function toText(result: ScanResult, options: { maxPerTier?: number } = {}): string {
  const max = options.maxPerTier ?? 20;
  const lines: string[] = retestText(result);
  const { byTier } = result.summary;
  lines.push(
    `Scanned ${result.pages.length} page view(s): ${result.summary.total} finding(s) — ` +
      `${byTier['violation'] ?? 0} violation, ${byTier['likely'] ?? 0} likely, ${byTier['needs-review'] ?? 0} needs review.`,
  );
  if (result.checked?.length)
    lines.push(
      `AI judges also reviewed ${result.checked.length} element(s) and judged them sufficient (see "checked" in report.json).`,
    );
  const sorted = [...result.findings].sort(
    (a, b) => compareTiers(a.tier, b.tier) || a.ruleId.localeCompare(b.ruleId),
  );
  for (const tier of ['violation', 'likely', 'needs-review'] as const) {
    const items = sorted.filter((f) => f.tier === tier);
    if (!items.length) continue;
    lines.push('', `${tier.toUpperCase()} (${items.length})`);
    for (const f of items.slice(0, max)) {
      const sc = f.wcag.map((s) => `${s} ${getSuccessCriterion(s)?.title ?? ''}`.trim()).join('; ');
      lines.push(
        `  ${f.ruleId}  ${f.target.selector}`,
        `    ${f.message}`,
        `    WCAG ${sc} · ${f.page.url}${f.page.state !== 'default' ? ` [${f.page.state}]` : ''}`,
      );
      const rec = recommendationOf(f);
      if (rec) lines.push(`    ${recommendationText(rec)}`);
    }
    if (items.length > max) lines.push(`  … and ${items.length - max} more`);
  }
  for (const e of result.errors)
    lines.push(`! ${e.engine} failed on ${e.url} [${e.state}]: ${e.message}`);
  return lines.join('\n') + '\n';
}
