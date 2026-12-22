import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startStaticServer } from '@clear-a11y/browser';
import type { ClearA11yConfigInput, Finding, PassRecord, ResolvedFinding } from '@clear-a11y/core';
import { createScanner, type ScannerOptions } from '../scan.js';
import { offlineEgress } from './external.js';

/**
 * The 2.4.1 diagnostic (#206 item 6): W3C ACT composite rule cf77f2 (Bypass Blocks) is scored in
 * the external suite, but its four atomic rules, one per way past a repeated block, map to no WCAG
 * criterion on their own and are excluded from scoring. Their passed and failed examples still say
 * which mechanisms Clear A11Y verifies, which it asks about and which it misses. This runs them,
 * unscored, and reports one row per mechanism, apart from recall.
 */

/** The atomic rules behind cf77f2, with the bypass mechanism each one tests. */
export const BYPASS_DIAGNOSTIC_RULES = [
  { id: '3e12e1', mechanism: 'A control that hides the block (collapsible block)' },
  { id: 'ye5d6e', mechanism: 'An instrument to move focus (skip link)' },
  { id: '047fe0', mechanism: 'A heading at the start of the content' },
  { id: 'b40fd1', mechanism: 'A landmark around the content' },
] as const;

/** Where the vendored examples live in the act-rules site (mirrors the w3.org paths). */
const PREFIX = 'WAI/content-assets/wcag-act-rules/';

/** One passed or failed example of an atomic rule. */
export interface BypassCase {
  ruleId: string;
  /** "Passed Example 1". */
  title: string;
  expected: 'passed' | 'failed';
  /** Path inside the act-rules site directory. */
  page: string;
}

/** The entries of ACT's testcases.json this diagnostic reads. */
interface Testcase {
  ruleId: string;
  testcaseTitle: string;
  expected: string;
  relativePath: string;
}

/**
 * The diagnostic's examples from ACT's testcases.json: the passed and failed HTML examples of the
 * four atomic rules, in the file's order. Inapplicable examples make no claim and are left out. Pure.
 */
export function bypassCases(testcases: readonly Testcase[]): BypassCase[] {
  const ids = new Set<string>(BYPASS_DIAGNOSTIC_RULES.map((r) => r.id));
  return testcases
    .filter(
      (t) =>
        ids.has(t.ruleId) &&
        (t.expected === 'passed' || t.expected === 'failed') &&
        t.relativePath.endsWith('.html'),
    )
    .map((t) => ({
      ruleId: t.ruleId,
      title: t.testcaseTitle,
      expected: t.expected as 'passed' | 'failed',
      page: `${PREFIX}${t.relativePath}`,
    }));
}

/**
 * What a scan said about 2.4.1 on one page:
 * - `flagged`: a 2.4.1 finding Clear A11Y stands behind (`violation` or `likely`);
 * - `asked`: a 2.4.1 question (`needs-review`);
 * - `verified`: no 2.4.1 finding, and an engine operated a bypass and recorded a pass (ADR 0003);
 * - `silent`: nothing about 2.4.1.
 */
export type BypassOutcome = 'flagged' | 'asked' | 'verified' | 'silent';

export interface BypassPageResult {
  outcome: BypassOutcome;
  /** The 2.4.1 rules that reported, in order. */
  ruleIds: string[];
  /** The mechanisms the passes name (`evidence.data.mechanism`: skip-link, toggle, content-first). */
  mechanisms: string[];
}

const BYPASS_SC = '2.4.1';

/** Classifies one page's scan for the diagnostic. Pure. */
export function classifyBypass(scan: {
  findings: readonly Finding[];
  passes?: readonly PassRecord[];
  resolved?: readonly ResolvedFinding[];
}): BypassPageResult {
  const findings = scan.findings.filter((f) => f.wcag.includes(BYPASS_SC));
  const passes = [...(scan.passes ?? []), ...(scan.resolved ?? []).map((r) => r.resolvedBy)].filter(
    (p) => p.wcag.includes(BYPASS_SC),
  );
  const mechanisms = [
    ...new Set(
      passes
        .map((p) => p.evidence?.data?.['mechanism'])
        .filter((m): m is string => typeof m === 'string'),
    ),
  ];
  const ruleIds = [...new Set(findings.map((f) => f.ruleId))];
  const outcome: BypassOutcome = findings.some((f) => f.tier !== 'needs-review')
    ? 'flagged'
    : findings.length
      ? 'asked'
      : passes.length
        ? 'verified'
        : 'silent';
  return { outcome, ruleIds, mechanisms };
}

/** One example with what the scan said. */
export interface BypassCaseResult extends BypassCase, BypassPageResult {}

/** Counts for one mechanism. */
export interface BypassMechanismRow {
  ruleId: string;
  mechanism: string;
  /** Passed examples (a working mechanism): verified, silent, asked, flagged. */
  passed: Record<BypassOutcome, number>;
  /** Failed examples (no working mechanism): flagged, asked, verified, silent. */
  failed: Record<BypassOutcome, number>;
}

export interface BypassDiagnosticResult {
  generatedAt: string;
  label?: string;
  rows: BypassMechanismRow[];
  cases: BypassCaseResult[];
}

const zero = (): Record<BypassOutcome, number> => ({
  flagged: 0,
  asked: 0,
  verified: 0,
  silent: 0,
});

/** One row per mechanism, in `BYPASS_DIAGNOSTIC_RULES` order. Pure. */
export function summarizeBypassDiagnostic(
  cases: readonly BypassCaseResult[],
  options: { now?: Date; label?: string } = {},
): BypassDiagnosticResult {
  const rows = BYPASS_DIAGNOSTIC_RULES.map((r) => {
    const row: BypassMechanismRow = {
      ruleId: r.id,
      mechanism: r.mechanism,
      passed: zero(),
      failed: zero(),
    };
    for (const c of cases.filter((x) => x.ruleId === r.id)) row[c.expected][c.outcome]++;
    return row;
  });
  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    ...(options.label ? { label: options.label } : {}),
    rows,
    cases: [...cases],
  };
}

const total = (r: Record<BypassOutcome, number>) => r.flagged + r.asked + r.verified + r.silent;

/** The diagnostic as Markdown: one row per mechanism, then each example. Pure. */
export function bypassDiagnosticToMarkdown(result: BypassDiagnosticResult): string {
  const lines = [
    '# 2.4.1 Bypass Blocks: per-mechanism diagnostic',
    '',
    `_Generated ${result.generatedAt}${result.label ? ` · ${result.label}` : ''}. Unscored: these W3C ACT atomic rules map to no WCAG criterion on their own, so they are not part of recall or precision._`,
    '',
    'Passed examples have a working way past the block: the hope is **verified** (an engine operated it and recorded a pass) or silent, and every **asked** is a question a person answers for nothing. Failed examples have none: the hope is **flagged** or **asked**.',
    '',
    '| ACT rule | Mechanism | Passed: verified | Passed: silent | Passed: asked | Passed: flagged | Failed: flagged | Failed: asked | Failed: missed |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...result.rows.map(
      (r) =>
        `| [${r.ruleId}](https://www.w3.org/WAI/standards-guidelines/act/rules/${r.ruleId}/) | ${r.mechanism} | ${r.passed.verified}/${total(r.passed)} | ${r.passed.silent} | ${r.passed.asked} | ${r.passed.flagged} | ${r.failed.flagged}/${total(r.failed)} | ${r.failed.asked} | ${r.failed.verified + r.failed.silent} |`,
    ),
    '',
    '## Examples',
    '',
    '| ACT rule | Example | Expected | Outcome | 2.4.1 rules | Passes recorded |',
    '| --- | --- | --- | --- | --- | --- |',
    ...result.cases.map(
      (c) =>
        `| ${c.ruleId} | ${c.title} | ${c.expected} | ${c.outcome} | ${c.ruleIds.map((id) => `\`${id}\``).join(', ') || '–'} | ${c.mechanisms.join(', ') || '–'} |`,
    ),
    '',
  ];
  return lines.join('\n');
}

export interface BypassDiagnosticOptions extends Omit<ScannerOptions, 'config' | 'egress'> {
  /** fixtures/external: the act-rules folder with its site and testcases.json. */
  externalDir: string;
  config?: ClearA11yConfigInput;
  label?: string;
  onPage?: (page: string, outcome: BypassOutcome) => void;
}

/**
 * Serves the vendored ACT examples on 127.0.0.1 with no network access, scans each diagnostic
 * example on its own (as the external suite does) and summarizes the outcomes per mechanism.
 */
export async function runBypassDiagnostic(
  options: BypassDiagnosticOptions,
): Promise<BypassDiagnosticResult> {
  const dir = join(options.externalDir, 'act-rules');
  const { testcases } = JSON.parse(await readFile(join(dir, 'testcases.json'), 'utf-8')) as {
    testcases: Testcase[];
  };
  const cases = bypassCases(testcases);
  const server = await startStaticServer({ root: join(dir, 'site') });
  const scanner = await createScanner({
    ...options,
    egress: offlineEgress(server.origin),
    config: { ...options.config, output: { screenshots: false, ...options.config?.output } },
  });
  try {
    const results: BypassCaseResult[] = [];
    for (const c of cases) {
      const scan = await scanner.scanUrl(server.url(`/${c.page}`));
      const result = classifyBypass(scan);
      results.push({ ...c, ...result });
      options.onPage?.(c.page, result.outcome);
    }
    return summarizeBypassDiagnostic(results, options.label ? { label: options.label } : {});
  } finally {
    await scanner.close();
    await server.close();
  }
}
