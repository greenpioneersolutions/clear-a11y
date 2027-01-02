import { runFixtureBenchmark } from './fixtures.js';
import { round } from './score.js';
import type { BenchmarkResult } from './types.js';

/**
 * The flash layer (#176), scored on its own like the PDF and native layers. engine-visual's flash
 * check (SC 2.3.1) is opt-in (`visual.flash`, it records each page for a few seconds) and the site
 * scan has no per-page config, so its barrier page is left out of the site numbers
 * (fixtures/src/fixtures.test.ts, `NOT_SCORED`) and scored here instead: the pages listed in
 * `fixtures/expected-flash/` scanned with `visual.flash` on and only engine-visual running. The
 * site numbers don't change.
 */
export interface FlashBenchmarkResult {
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

export interface FlashBenchmarkOptions {
  /** Directory with the fixture pages (served on localhost). */
  siteDir: string;
  /** `fixtures/expected-flash`. */
  expectedDir: string;
  onPage?: (page: string, findings: number) => void;
}

/** Pure: the flash section from a scored fixture run. */
export function toFlashBenchmark(result: BenchmarkResult): FlashBenchmarkResult {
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

/** Serves the fixture site, scans the flash pages with only engine-visual (`visual.flash` on) and scores them. */
export async function runFlashBenchmark(
  options: FlashBenchmarkOptions,
): Promise<FlashBenchmarkResult> {
  const result = await runFixtureBenchmark({
    siteDir: options.siteDir,
    expectedDir: options.expectedDir,
    config: { visual: { flash: true } },
    only: ['visual'],
    label: 'flash',
    concurrency: 1,
    ...(options.onPage ? { onPage: options.onPage } : {}),
  });
  return toFlashBenchmark(result);
}

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** The flash section of the seeded benchmark report. */
export function flashBenchmarkToMarkdown(r: FlashBenchmarkResult): string {
  const lines = [
    '## Flash layer (opt-in, visual.flash)',
    '',
    `${r.pages} fixture page(s) listed in \`fixtures/expected-flash/\`, scanned with \`visual.flash\` on and only engine-visual running (SC 2.3.1, pages recorded at 30 frames a second of page time). Separate from the site numbers above, which leave the flash barrier page out.`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall (any tier) | ${pct(r.recall)} (${r.matchedIssues}/${r.expectedIssues}) |`,
    `| Precision of \`violation\` | ${pct(r.violation.precision)} (${r.violation.truePositive}/${r.violation.total}) |`,
    `| Findings | ${r.findings.total} (violation ${r.findings.byTier.violation}, likely ${r.findings.byTier.likely}, needs-review ${r.findings.byTier['needs-review']}) |`,
    `| Noise on correct-pattern pages | ${r.correctPatternNoise.length} |`,
  ];
  if (r.missed.length) {
    lines.push('', '### Flash issues missed', '');
    for (const m of r.missed) lines.push(`- \`${m.id}\`: ${m.description}`);
  }
  if (r.unmatchedFindings.length) {
    lines.push('', '### Flash findings matching no expected issue', '');
    for (const f of r.unmatchedFindings)
      lines.push(`- \`${f.page}\` \`${f.selector}\` ${f.ruleId} (${f.tier})`);
  }
  if (r.correctPatternNoise.length) {
    lines.push('', '### Flash findings on correct-pattern pages', '');
    for (const f of r.correctPatternNoise)
      lines.push(`- \`${f.page}\` \`${f.selector}\` ${f.ruleId} (${f.tier})`);
  }
  lines.push('');
  return lines.join('\n');
}
