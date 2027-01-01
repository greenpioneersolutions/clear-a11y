import type { BenchmarkResult, TierPrecision } from '@clear-a11y/runner';
import type { ExpectedPage } from '@clear-a11y/core';
import { pct } from '../seeded.js';
import type { SuiteManifest } from './suite.js';
import type { SuiteToolId } from './tools.js';

export { SUITE_TOOLS, TOOL_NAMES, type SuiteToolId } from './tools.js';

/** One tool's run of the suite: its score on the criterion, or why it didn't run. */
export interface SuiteToolRun {
  id: SuiteToolId;
  name: string;
  /** How the tool was run, in one sentence (engines, states, version or policy). */
  how: string;
  /** Set when the tool didn't run, with the reason. */
  skipped?: string;
  /** Scored on the suite's criterion only. Absent when skipped. */
  result?: BenchmarkResult;
  /** Page views where the tool's engine failed (scan errors). */
  pageErrors?: number;
  /** The first such error, to show why. */
  firstError?: string;
}

/** `bench-results/<suite id>/latest.json`. */
export interface SuiteRunResult {
  suite: {
    id: string;
    name: string;
    criterion: string;
    description: string;
    pages: number;
    correctPatternPages: number;
    expectedIssues: number;
    groups: Record<string, { description: string; pages: number; expectedIssues: number }>;
  };
  generatedAt: string;
  label?: string;
  tools: SuiteToolRun[];
  /** Seeded pages with an issue on the criterion that the suite doesn't list yet. */
  notInSuite: string[];
}

/** The suite block of the result: page and issue counts, overall and per pattern group. */
export function suiteSummary(
  manifest: SuiteManifest,
  expected: readonly ExpectedPage[],
): SuiteRunResult['suite'] {
  const count = (pages: readonly ExpectedPage[]) => pages.reduce((n, p) => n + p.issues.length, 0);
  return {
    id: manifest.id,
    name: manifest.name,
    criterion: manifest.criterion,
    description: manifest.description,
    pages: expected.length,
    correctPatternPages: expected.filter((p) => p.correctPattern).length,
    expectedIssues: count(expected),
    groups: Object.fromEntries(
      Object.entries(manifest.groups).map(([key, description]) => {
        const pages = expected.filter((p) => p.group === key);
        return [key, { description, pages: pages.length, expectedIssues: count(pages) }];
      }),
    ),
  };
}

const ratio = (matched: number, total: number) => `${matched}/${total}`;
const tierCell = (t: TierPrecision | undefined) =>
  t ? `${pct(t.precision)} (${ratio(t.matched, t.total)})` : 'n/a';
/**
 * Text for a markdown table cell: backslashes escaped first, then pipes, and line breaks turned
 * into spaces (cells can't hold a pipe or a line break).
 */
export const cell = (text: string) =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/[\r\n]+/g, ' ');

/** One console line per tool. */
export function suiteConsoleLines(run: SuiteRunResult): string[] {
  return run.tools.map((t) => {
    if (!t.result) return `${t.name}: skipped (${t.skipped ?? 'not run'})`;
    const r = t.result;
    const tiers = r.precisionByTier;
    return (
      `${t.name}: recall ${pct(r.recall)} (${ratio(r.matchedIssues, r.expectedIssues)}) · ` +
      `violation precision ${pct(r.violation.precision)} (${ratio(r.violation.truePositive, r.violation.total)}) · ` +
      `likely precision ${tierCell(tiers?.likely)} · ` +
      `needs-review precision ${tierCell(tiers?.['needs-review'])} · ` +
      `correct-pattern pages with findings ${ratio(r.correctPatternPagesWithNoise ?? 0, r.correctPatternPages)}` +
      (t.pageErrors ? ` · ${t.pageErrors} page view(s) with errors` : '')
    );
  });
}

/** `latest.md`: the head-to-head tables. */
export function suiteToMarkdown(run: SuiteRunResult, expected: readonly ExpectedPage[]): string {
  const s = run.suite;
  const lines: string[] = [];
  lines.push(`# ${s.name}${run.label ? ` (${run.label})` : ''}`, '');
  lines.push(
    `Generated ${run.generatedAt} · ${s.pages} pages (${s.correctPatternPages} correct-pattern) · ` +
      `${s.expectedIssues} expected issues on ${s.criterion}.`,
    '',
    'Every tool scans the same fixture pages, served on 127.0.0.1 with no network. Only findings ' +
      `that cite ${s.criterion} count: they match an expected issue as in the seeded benchmark, and ` +
      'any other finding of theirs counts against precision (on a correct-pattern page, as noise). ' +
      '`likely` and `needs-review` precision are lower bounds and reporting only.',
    '',
  );

  lines.push('## Results by tool', '');
  lines.push(
    '| Tool | Recall | `violation` precision | `likely` precision | `needs-review` precision | Correct-pattern pages with findings |',
    '|---|---|---|---|---|---|',
  );
  for (const t of run.tools) {
    const r = t.result;
    if (!r) {
      lines.push(`| ${t.name} | skipped | | | | |`);
      continue;
    }
    lines.push(
      `| ${t.name} | ${pct(r.recall)} (${ratio(r.matchedIssues, r.expectedIssues)}) | ` +
        `${pct(r.violation.precision)} (${ratio(r.violation.truePositive, r.violation.total)}) | ` +
        `${tierCell(r.precisionByTier?.likely)} | ${tierCell(r.precisionByTier?.['needs-review'])} | ` +
        `${ratio(r.correctPatternPagesWithNoise ?? 0, r.correctPatternPages)} |`,
    );
  }
  lines.push('', '**How each tool ran**', '');
  for (const t of run.tools) {
    lines.push(
      `- **${t.name}**: ${t.how}` +
        (t.skipped ? ` Skipped: ${t.skipped}.` : '') +
        (t.pageErrors
          ? ` ${t.pageErrors} page view(s) had an engine error (first: ${cell(t.firstError ?? 'unknown')}).`
          : ''),
    );
  }
  lines.push('');

  lines.push('## Recall by pattern', '');
  lines.push(
    `| Pattern | Pages | ${run.tools.map((t) => t.name).join(' | ')} |`,
    `|---|---|${run.tools.map(() => '---').join('|')}|`,
  );
  for (const [key, g] of Object.entries(s.groups)) {
    const cells = run.tools.map((t) => {
      const bg = t.result?.byGroup?.[key];
      if (!t.result) return 'skipped';
      if (!bg) return 'n/a';
      return `${ratio(bg.matchedIssues, bg.expectedIssues)} · noise ${ratio(bg.correctPatternPagesWithNoise, bg.correctPatternPages)}`;
    });
    lines.push(`| ${key}: ${cell(g.description)} | ${g.pages} | ${cells.join(' | ')} |`);
  }
  lines.push(
    '',
    'Each cell: matched / expected issues, then correct-pattern pages with findings / correct-pattern pages.',
    '',
  );

  lines.push('## Results by issue', '');
  lines.push(
    `| Issue | Pattern | ${run.tools.map((t) => t.name).join(' | ')} |`,
    `|---|---|${run.tools.map(() => '---').join('|')}|`,
  );
  for (const page of expected) {
    for (const issue of page.issues) {
      const cells = run.tools.map((t) => {
        if (!t.result) return 'skipped';
        const m = t.result.matched?.find((x) => x.page === page.page && x.id === issue.id);
        return m ? `found (${m.rules.map((r) => `\`${r}\``).join(', ')})` : 'missed';
      });
      lines.push(`| \`${issue.id}\` | ${page.group ?? ''} | ${cells.join(' | ')} |`);
    }
  }
  lines.push('');

  const stray = run.tools.flatMap((t) =>
    t.result
      ? [
          ...t.result.falsePositives.map((f) => ({ tool: t.name, ...f, where: 'barrier page' })),
          ...(t.result.unmatchedFindings ?? []).map((f) => ({
            tool: t.name,
            ...f,
            where: 'barrier page',
          })),
          ...t.result.correctPatternNoise.map((f) => ({
            tool: t.name,
            ...f,
            where: 'correct-pattern page',
          })),
        ]
      : [],
  );
  if (stray.length) {
    lines.push(`## ${s.criterion} findings that matched no expected issue`, '');
    lines.push('| Tool | Page | Where | Rule | Tier | Selector |', '|---|---|---|---|---|---|');
    for (const f of stray) {
      lines.push(
        `| ${f.tool} | \`${f.page}\` | ${f.where} | \`${f.ruleId}\` | ${f.tier} | \`${cell(f.selector)}\` |`,
      );
    }
    lines.push('');
  }

  if (run.notInSuite.length) {
    lines.push('## Seeded pages not in the suite yet', '');
    lines.push(
      `These seeded pages have an expected issue on ${s.criterion} but aren't listed in \`fixtures/suites/${s.id}.json\`:`,
      '',
      ...run.notInSuite.map((p) => `- \`${p}\``),
      '',
    );
  }
  return lines.join('\n');
}
