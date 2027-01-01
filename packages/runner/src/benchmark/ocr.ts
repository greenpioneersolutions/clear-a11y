import { loadOcrModule } from '../ocr.js';
import { runFixtureBenchmark } from './fixtures.js';
import { round } from './score.js';
import type { BenchmarkResult } from './types.js';

/**
 * The OCR layer (#174, ADR 0037), scored on its own like the PDF and native layers. engine-ocr is
 * opt-in and the site scan has no per-page config, so its barrier pages are left out of the site
 * numbers (fixtures/src/fixtures.test.ts, `NOT_SCORED`) and scored here instead: the pages listed
 * in `fixtures/expected-ocr/` scanned with `engines.ocr` on and only the OCR engine running. The
 * site numbers don't change.
 */
export interface OcrBenchmarkResult {
  /** Why the layer was not measured (engine-ocr is not installed). Numbers are then zero. */
  skipped?: string;
  pages: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: BenchmarkResult['violation'];
  findings: BenchmarkResult['findings'];
  missed: BenchmarkResult['missed'];
  falsePositives: BenchmarkResult['falsePositives'];
  unmatchedFindings: NonNullable<BenchmarkResult['unmatchedFindings']>;
  correctPatternNoise: BenchmarkResult['correctPatternNoise'];
}

export interface OcrBenchmarkOptions {
  /** Directory with the fixture pages (served on localhost). */
  siteDir: string;
  /** `fixtures/expected-ocr`. */
  expectedDir: string;
  onPage?: (page: string, findings: number) => void;
  /** Loads engine-ocr (tests). Default: the installed package. */
  load?: () => Promise<unknown>;
}

const empty = (skipped: string): OcrBenchmarkResult => ({
  skipped,
  pages: 0,
  expectedIssues: 0,
  matchedIssues: 0,
  recall: 0,
  violation: { total: 0, truePositive: 0, falsePositive: 0, precision: null },
  findings: { total: 0, byTier: { violation: 0, likely: 0, 'needs-review': 0 } },
  missed: [],
  falsePositives: [],
  unmatchedFindings: [],
  correctPatternNoise: [],
});

/** Pure: the OCR section from a scored fixture run. */
export function toOcrBenchmark(result: BenchmarkResult): OcrBenchmarkResult {
  return {
    pages: result.pages,
    expectedIssues: result.expectedIssues,
    matchedIssues: result.matchedIssues,
    recall: round(result.recall),
    violation: result.violation,
    findings: result.findings,
    missed: result.missed,
    falsePositives: result.falsePositives,
    unmatchedFindings: result.unmatchedFindings ?? [],
    correctPatternNoise: result.correctPatternNoise,
  };
}

/**
 * Serves the fixture site, scans the OCR pages with only engine-ocr (`engines.ocr` on) and scores
 * them. Without the package the section records why it was skipped.
 */
export async function runOcrBenchmark(options: OcrBenchmarkOptions): Promise<OcrBenchmarkResult> {
  if (!(await loadOcrModule(options.load))) return empty('@clear-a11y/engine-ocr is not installed');
  const result = await runFixtureBenchmark({
    siteDir: options.siteDir,
    expectedDir: options.expectedDir,
    config: { engines: { ocr: true } },
    only: ['ocr'],
    label: 'ocr',
    concurrency: 1,
    ...(options.onPage ? { onPage: options.onPage } : {}),
  });
  return toOcrBenchmark(result);
}

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** The OCR section of the seeded benchmark report. */
export function ocrBenchmarkToMarkdown(r: OcrBenchmarkResult): string {
  const title = '## OCR layer (opt-in, engines.ocr)';
  if (r.skipped)
    return [title, '', `Not measured: ${r.skipped}. CI measures it in benchmark shard 1.`, ''].join(
      '\n',
    );
  const lines = [
    title,
    '',
    `${r.pages} fixture page(s) listed in \`fixtures/expected-ocr/\`, scanned with \`engines.ocr\` on and only engine-ocr running (tesseract.js, offline). Separate from the site numbers above, which leave the OCR barrier pages out.`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall (any tier) | ${pct(r.recall)} (${r.matchedIssues}/${r.expectedIssues}) |`,
    `| Precision of \`violation\` | ${pct(r.violation.precision)} (${r.violation.truePositive}/${r.violation.total}) |`,
    `| Findings | ${r.findings.total} (violation ${r.findings.byTier.violation}, likely ${r.findings.byTier.likely}, needs-review ${r.findings.byTier['needs-review']}) |`,
    `| Noise on correct-pattern pages | ${r.correctPatternNoise.length} |`,
  ];
  if (r.missed.length) {
    lines.push('', '### OCR issues missed', '');
    for (const m of r.missed) lines.push(`- \`${m.id}\`: ${m.description}`);
  }
  if (r.unmatchedFindings.length) {
    lines.push('', '### OCR findings matching no expected issue', '');
    for (const f of r.unmatchedFindings)
      lines.push(`- \`${f.page}\` \`${f.selector}\` ${f.ruleId} (${f.tier})`);
  }
  if (r.correctPatternNoise.length) {
    lines.push('', '### OCR findings on correct-pattern pages', '');
    for (const f of r.correctPatternNoise)
      lines.push(`- \`${f.page}\` \`${f.selector}\` ${f.ruleId} (${f.tier})`);
  }
  lines.push('');
  return lines.join('\n');
}
