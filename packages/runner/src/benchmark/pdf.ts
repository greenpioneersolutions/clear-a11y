import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startStaticServer } from '@clear-a11y/browser';
import { compareSc, getSuccessCriterion, type Finding, type Tier } from '@clear-a11y/core';
import { createPdfEngine, createVeraPdfValidator, type PdfValidator } from '@clear-a11y/engine-pdf';
import { z } from 'zod';
import { createScanner } from '../scan.js';
import { pagePathOf } from './match.js';
import { tallyCriteria, type CriterionTally } from './criteria.js';
import { round } from './score.js';
import type { Ratio } from './types.js';

/**
 * Ground truth for one fixture PDF: `fixtures/expected-pdf/<name>.json`. The PDF lives in the
 * fixture site and is reached the way a user's PDFs are: through a link on `linkedFrom`.
 *
 * An issue matches a finding on the same PDF, at the same location (`page` N, or the whole
 * document when `page` is absent), with an overlapping WCAG SC.
 */
export const PdfExpectedIssueSchema = z.object({
  id: z.string(),
  /** 1-based PDF page; absent for document-level issues (metadata, structure tree). */
  page: z.number().int().positive().optional(),
  /** Rule we expect to fire (informational; matching uses location and SC). */
  rule: z.string().optional(),
  /** First SC is the primary one used for recall-by-SC. */
  wcag: z.array(z.string()).min(1),
  description: z.string(),
});
export type PdfExpectedIssue = z.infer<typeof PdfExpectedIssueSchema>;

export const PdfExpectedSchema = z
  .object({
    $schema: z.string().optional(),
    /** Fixture-site path of the PDF, e.g. "pdf/barriers.pdf". */
    document: z.string(),
    /** Fixture-site page that links to it. */
    linkedFrom: z.string(),
    title: z.string(),
    /** An accessible PDF: any finding on it is noise. */
    correctPattern: z.boolean(),
    issues: z.array(PdfExpectedIssueSchema),
  })
  .refine((d) => !d.correctPattern || d.issues.length === 0, {
    message: 'a correct-pattern PDF has no issues',
  });
export type PdfExpected = z.infer<typeof PdfExpectedSchema>;

const pdfPage = (f: Finding): number | undefined => {
  const page = f.evidence.data?.['pdfPage'];
  return typeof page === 'number' ? page : undefined;
};

/** Whether `finding` (already known to be on the right PDF) is the expected issue. */
export function pdfFindingMatchesIssue(finding: Finding, issue: PdfExpectedIssue): boolean {
  return pdfPage(finding) === issue.page && finding.wcag.some((sc) => issue.wcag.includes(sc));
}

export interface PdfBenchmarkResult {
  /** Why the layer was not measured (veraPDF is not installed). Numbers are then zero. */
  skipped?: string;
  documents: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: {
    total: number;
    truePositive: number;
    falsePositive: number;
    precision: number | null;
  };
  findings: { total: number; byTier: Record<Tier, number> };
  /** Per criterion, counting every criterion an issue lists (rule in `criteria.ts`). */
  bySc: Record<string, Ratio>;
  byDocument: Record<string, Ratio>;
  missed: Array<{
    document: string;
    id: string;
    where: string;
    wcag: string[];
    description: string;
  }>;
  falsePositives: Array<{ document: string; ruleId: string; where: string; message: string }>;
  /** Findings of any tier on correct-pattern PDFs. */
  correctPatternNoise: Array<{ document: string; ruleId: string; where: string; tier: Tier }>;
}

export interface PdfBenchmarkEntry {
  expected: PdfExpected;
  findings: readonly Finding[];
}

const ratio = (e: number, m: number): Ratio => ({
  expected: e,
  matched: m,
  recall: e === 0 ? 1 : round(m / e),
});

const whereOf = (page?: number) => (page ? `page ${page}` : 'document');

function emptyResult(): PdfBenchmarkResult {
  return {
    documents: 0,
    expectedIssues: 0,
    matchedIssues: 0,
    recall: 0,
    violation: { total: 0, truePositive: 0, falsePositive: 0, precision: null },
    findings: { total: 0, byTier: { violation: 0, likely: 0, 'needs-review': 0 } },
    bySc: {},
    byDocument: {},
    missed: [],
    falsePositives: [],
    correctPatternNoise: [],
  };
}

/** Scores the PDF findings against the expected-pdf files. Pure. */
export function scorePdfBenchmark(entries: readonly PdfBenchmarkEntry[]): PdfBenchmarkResult {
  const r = emptyResult();
  const bySc: CriterionTally = {};
  const byDocument: Record<string, { e: number; m: number }> = {};
  r.documents = entries.length;
  for (const { expected, findings } of entries) {
    const document = expected.document;
    byDocument[document] ??= { e: 0, m: 0 };
    for (const f of findings) {
      r.findings.total++;
      r.findings.byTier[f.tier]++;
      if (expected.correctPattern)
        r.correctPatternNoise.push({
          document,
          ruleId: f.ruleId,
          where: whereOf(pdfPage(f)),
          tier: f.tier,
        });
      if (f.tier !== 'violation') continue;
      r.violation.total++;
      if (expected.issues.some((i) => pdfFindingMatchesIssue(f, i))) r.violation.truePositive++;
      else
        r.falsePositives.push({
          document,
          ruleId: f.ruleId,
          where: whereOf(pdfPage(f)),
          message: f.message,
        });
    }
    for (const issue of expected.issues) {
      const hits = findings.filter((f) => pdfFindingMatchesIssue(f, issue));
      tallyCriteria(bySc, issue.wcag, hits);
      r.expectedIssues++;
      byDocument[document].e++;
      if (hits.length) {
        r.matchedIssues++;
        byDocument[document].m++;
      } else
        r.missed.push({
          document,
          id: issue.id,
          where: whereOf(issue.page),
          wcag: issue.wcag,
          description: issue.description,
        });
    }
  }
  r.recall = r.expectedIssues === 0 ? 0 : round(r.matchedIssues / r.expectedIssues);
  r.violation.falsePositive = r.violation.total - r.violation.truePositive;
  r.violation.precision =
    r.violation.total === 0 ? null : round(r.violation.truePositive / r.violation.total);
  r.bySc = Object.fromEntries(
    Object.entries(bySc)
      .sort(([a], [b]) => compareSc(a, b))
      .map(([k, v]) => [k, ratio(v.e, v.m)]),
  );
  r.byDocument = Object.fromEntries(
    Object.entries(byDocument)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, ratio(v.e, v.m)]),
  );
  return r;
}

/** Loads every `<dir>/*.json` expected-PDF file. */
export async function loadPdfExpected(dir: string): Promise<PdfExpected[]> {
  const files = (await readdir(dir).catch(() => [] as string[]))
    .filter((f) => f.endsWith('.json'))
    .sort();
  return Promise.all(
    files.map(async (file) => {
      const parsed = PdfExpectedSchema.safeParse(
        JSON.parse(await readFile(join(dir, file), 'utf-8')),
      );
      if (!parsed.success) throw new Error(`expected-pdf/${file}: ${parsed.error.message}`);
      return parsed.data;
    }),
  );
}

/**
 * Serves the fixture site, scans every page that links a fixture PDF with only the PDF engine,
 * and scores the PDF findings. Returns a skipped result (zeros and a reason) without veraPDF, so
 * the benchmark runs everywhere and the PDF numbers come from machines that have it.
 */
export async function runPdfBenchmark(options: {
  siteDir: string;
  expectedDir: string;
  validator?: PdfValidator;
  onDocument?: (document: string, findings: number) => void;
}): Promise<PdfBenchmarkResult> {
  const expected = await loadPdfExpected(options.expectedDir);
  if (!expected.length) return emptyResult();
  const status = await (options.validator ?? createVeraPdfValidator()).available();
  if (!status.ok) return { ...emptyResult(), skipped: status.reason };
  const server = await startStaticServer({ root: options.siteDir });
  const scanner = await createScanner({
    config: { engines: { pdf: true }, output: { screenshots: false } },
    only: ['pdf'],
    ...(options.validator ? { engines: [createPdfEngine({ validator: options.validator })] } : {}),
  });
  try {
    const base = server.url('/');
    const byDocument = new Map<string, Finding[]>();
    for (const page of [...new Set(expected.map((e) => e.linkedFrom))]) {
      const result = await scanner.scanUrl(new URL(page, base).href);
      for (const f of result.findings) {
        const doc = pagePathOf(f.page.url, base);
        byDocument.set(doc, [...(byDocument.get(doc) ?? []), f]);
      }
    }
    const entries = expected.map((e) => ({
      expected: e,
      findings: byDocument.get(e.document) ?? [],
    }));
    for (const e of entries) options.onDocument?.(e.expected.document, e.findings.length);
    return scorePdfBenchmark(entries);
  } finally {
    await scanner.close();
    await server.close();
  }
}

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** Markdown section for the PDF layer, appended to the benchmark report (no timestamps). */
export function pdfBenchmarkToMarkdown(r: PdfBenchmarkResult): string {
  if (r.skipped)
    return [
      '## PDF layer (veraPDF)',
      '',
      `Not measured on this machine: ${r.skipped}. The PDF layer needs veraPDF; CI measures it in benchmark shard 1.`,
      '',
    ].join('\n');
  const lines: string[] = [
    '## PDF layer (veraPDF)',
    '',
    `${r.documents} fixture PDF(s) in \`fixtures/site/pdf/\`, found through links on fixture pages and validated with veraPDF's PDF/UA-1 profile, scored by PDF, PDF page (or the whole document) and WCAG SC. Separate from the site numbers above.`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall (any tier) | ${pct(r.recall)} (${r.matchedIssues}/${r.expectedIssues}) |`,
    `| Precision of \`violation\` | ${pct(r.violation.precision)} (${r.violation.truePositive}/${r.violation.total}) |`,
    `| Findings | ${r.findings.total} (violation ${r.findings.byTier.violation}, likely ${r.findings.byTier.likely}, needs-review ${r.findings.byTier['needs-review']}) |`,
    `| Noise in correct-pattern PDFs | ${r.correctPatternNoise.length} |`,
    '',
    '| PDF | Recall | Matched / expected |',
    '|---|---|---|',
    ...Object.entries(r.byDocument).map(
      ([k, v]) => `| ${k} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
    ),
    '',
    '| SC | Title | Recall | Matched / expected |',
    '|---|---|---|---|',
    ...Object.entries(r.bySc).map(
      ([sc, v]) =>
        `| ${sc} | ${getSuccessCriterion(sc)?.title ?? ''} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
    ),
  ];
  if (r.falsePositives.length) {
    lines.push('', '### PDF false positives (violation tier)', '');
    for (const f of r.falsePositives)
      lines.push(`- \`${f.document}\` ${f.where} ${f.ruleId}: ${f.message}`);
  }
  if (r.correctPatternNoise.length) {
    lines.push('', '### PDF findings in correct-pattern PDFs', '');
    for (const f of r.correctPatternNoise)
      lines.push(`- \`${f.document}\` ${f.where} ${f.ruleId} [${f.tier}]`);
  }
  if (r.missed.length) {
    lines.push('', '### PDF issues missed', '');
    for (const m of r.missed)
      lines.push(`- \`${m.document}\` ${m.where} (${m.wcag.join(', ')}): ${m.description}`);
  }
  return lines.join('\n') + '\n';
}
