import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  benchmarkToMarkdown,
  flashBenchmarkToMarkdown,
  nativeBenchmarkToMarkdown,
  ocrBenchmarkToMarkdown,
  pdfBenchmarkToMarkdown,
  repoBenchmarkToMarkdown,
  type BenchmarkGaps,
  type BenchmarkResult,
  type FlashBenchmarkResult,
  type NativeBenchmarkResult,
  type OcrBenchmarkResult,
  type PdfBenchmarkResult,
  type RepoBenchmarkResult,
} from '@clear-a11y/runner';
import { breakdownsToMarkdown, insertAfterSection, type Breakdowns } from './breakdowns.js';
import {
  targetSizeDisagreementsLine,
  targetSizeDisagreementsToMarkdown,
  type TargetSizeDisagreementList,
} from './target-size-disagreements.js';
import {
  tabWalkTimingLine,
  tabWalkTimingToMarkdown,
  type TabWalkTimingSummary,
} from './tab-walk-timing.js';

/** Everything a seeded run reports: the site result and the layers scored on their own. */
export interface SeededRun {
  result: BenchmarkResult;
  repo?: RepoBenchmarkResult;
  pdf?: PdfBenchmarkResult;
  /** The opt-in flash check on its own pages (#176). */
  flash?: FlashBenchmarkResult;
  /** The opt-in OCR engine on its own pages (#174). */
  ocr?: OcrBenchmarkResult;
  native?: NativeBenchmarkResult;
  /** True when the AI layer ran with the mock provider (`--ai=mock`). */
  ai?: boolean;
  /** What the runner's Tab walk at 320 px and 200% text cost (#507). Timing only, never scored. */
  tabWalk?: TabWalkTimingSummary;
  /** 4.1.2 by kind and 1.3.2 by technique, Clear A11Y and the axe-core layer (#562). Reporting only. */
  breakdowns?: Breakdowns;
  /** Where the two target-size rules disagree (#562), written to its own files. Never scored. */
  targetSize?: TargetSizeDisagreementList;
}

/** File names of the target-size disagreement list, next to `latest.*`. */
export const TARGET_SIZE_DISAGREEMENTS_FILE = 'target-size-disagreements';

/** Writes the target-size disagreement list as `target-size-disagreements.{json,md}` in `dir`. */
export async function writeTargetSizeDisagreements(
  dir: string,
  list: TargetSizeDisagreementList,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, `${TARGET_SIZE_DISAGREEMENTS_FILE}.json`),
    JSON.stringify(list, null, 2) + '\n',
  );
  await writeFile(
    join(dir, `${TARGET_SIZE_DISAGREEMENTS_FILE}.md`),
    targetSizeDisagreementsToMarkdown(list),
  );
}

/** One console line for the gap tally (ADR 0026, decision 54). */
export const gapsLine = (g: BenchmarkGaps) =>
  `Gaps: ${g.pageViewsWithGap}/${g.pageViews} page views had a gap · ` +
  `${g.pageViewsPartial} page views in ${g.scansPartial}/${g.scans} scans would make a run partial` +
  (g.pageViewsPartial && g.partialByReason
    ? ` (${Object.entries(g.partialByReason)
        .map(([reason, n]) => `${reason} ${n}`)
        .join(', ')})`
    : '') +
  // Not gaps (ADR 0026 Amendment 1): listed apart so short pages don't read as partial scans.
  (g.pageViewsTooLittleText
    ? ` · ${g.pageViewsTooLittleText} page views with too little text`
    : '');

export const pct = (n: number | null) => (n === null ? 'n/a' : (n * 100).toFixed(1) + '%');

/**
 * One console line for the reporting-only metrics (#187): precision of `likely` and
 * `needs-review`, and review questions per page. Undefined for results without them.
 */
export function tierSummaryLine(r: BenchmarkResult): string | undefined {
  const t = r.precisionByTier;
  const q = r.questionsPerPage;
  if (!t || !q) return undefined;
  const nr = t['needs-review'];
  return (
    `likely precision ${pct(t.likely.precision)} (${t.likely.matched}/${t.likely.total}) · ` +
    `needs-review precision ${pct(nr.precision)} (${nr.matched}/${nr.total}) · ` +
    `questions per page: mean ${q.mean.toFixed(2)}, max ${q.max} (reporting only)`
  );
}

/** One console line per page group of a result (#187), for example W3C ACT's objective rules. */
export function groupLines(name: string, r: BenchmarkResult): string[] {
  return Object.entries(r.byGroup ?? {}).map(
    ([group, g]) =>
      `${name} ${group}: recall ${pct(g.recall)} (${g.matchedIssues}/${g.expectedIssues}) · ` +
      (g.matchedByTier
        ? `without needs-review ${pct(g.recallWithoutNeedsReview ?? null)} (${g.matchedByTier.violation + g.matchedByTier.likely}/${g.expectedIssues}) · `
        : '') +
      `violation precision ${pct(g.violation.precision)} (${g.violation.truePositive}/${g.violation.total}) · ` +
      `noise on passing pages ${g.correctPatternPagesWithNoise}/${g.correctPatternPages}`,
  );
}

export async function writeResults(
  dir: string,
  label: string | undefined,
  json: string,
  md: string,
) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'latest.json'), json);
  await writeFile(join(dir, 'latest.md'), md);
  if (label) {
    await writeFile(join(dir, `${label}.json`), json);
    await writeFile(join(dir, `${label}.md`), md);
  }
}

/** `latest.json` and `latest.md` of a seeded run. A sharded run writes these from `bench:merge`. */
export function seededFiles(run: SeededRun): { json: string; md: string } {
  const { result, repo, pdf, flash, ocr, native, tabWalk, breakdowns } = run;
  const json =
    JSON.stringify(
      {
        ...result,
        ...(repo ? { repo } : {}),
        ...(pdf ? { pdf } : {}),
        ...(flash ? { flash } : {}),
        ...(ocr ? { ocr } : {}),
        ...(native ? { native } : {}),
        ...(tabWalk ? { timing: { tabWalk } } : {}),
        ...(breakdowns ? { breakdowns } : {}),
      },
      null,
      2,
    ) + '\n';
  const aiNote = run.ai
    ? '\n> AI layer: mock provider answering from the synthetic recordings in `packages/test-utils/recordings/ai/`. This measures the plumbing (candidate selection, mapping, hardening), not model quality.\n'
    : '';
  const md =
    insertAfterSection(
      benchmarkToMarkdown(result).replace(/\n\n/, `\n${aiNote}\n`),
      'Recall by kind',
      breakdownsToMarkdown(breakdowns),
    ) +
    (repo ? `\n${repoBenchmarkToMarkdown(repo)}` : '') +
    (pdf ? `\n${pdfBenchmarkToMarkdown(pdf)}` : '') +
    (flash ? `\n${flashBenchmarkToMarkdown(flash)}` : '') +
    (ocr ? `\n${ocrBenchmarkToMarkdown(ocr)}` : '') +
    (native ? `\n${nativeBenchmarkToMarkdown(native)}` : '') +
    (tabWalk ? `\n${tabWalkTimingToMarkdown(tabWalk)}` : '');
  return { json, md };
}

/** The headline numbers of a seeded run, on the console. */
export function logSeededSummary(run: SeededRun, outDir: string): void {
  const { result, repo, pdf, flash, ocr, native } = run;
  const p = result.violation.precision;
  console.log(
    `\nRecall ${(result.recall * 100).toFixed(1)}% (${result.matchedIssues}/${result.expectedIssues}) · ` +
      `violation precision ${pct(p)} (${result.violation.truePositive}/${result.violation.total}) · ` +
      `noise on correct pages ${result.correctPatternNoise.length}`,
  );
  const tierLine = tierSummaryLine(result);
  if (tierLine) console.log(tierLine);
  if (result.gaps) console.log(gapsLine(result.gaps));
  if (run.tabWalk) console.log(tabWalkTimingLine(run.tabWalk));
  if (run.targetSize) console.log(targetSizeDisagreementsLine(run.targetSize));
  if (repo) {
    console.log(
      `Repo layer: recall ${(repo.recall * 100).toFixed(1)}% (${repo.matchedIssues}/${repo.expectedIssues}) · ` +
        `violation precision ${pct(repo.violation.precision)} (${repo.violation.truePositive}/${repo.violation.total}) · ` +
        `noise in correct files ${repo.correctFileNoise.length}` +
        (repo.unmatchedFindings ? ` · unmatched ${repo.unmatchedFindings.length}` : ''),
    );
  }
  if (pdf?.skipped) console.log(`PDF layer: skipped (${pdf.skipped})`);
  else if (pdf) {
    console.log(
      `PDF layer: recall ${(pdf.recall * 100).toFixed(1)}% (${pdf.matchedIssues}/${pdf.expectedIssues}) · ` +
        `violation precision ${pct(pdf.violation.precision)} (${pdf.violation.truePositive}/${pdf.violation.total}) · ` +
        `noise in correct PDFs ${pdf.correctPatternNoise.length}`,
    );
  }
  if (flash) {
    console.log(
      `Flash layer: recall ${(flash.recall * 100).toFixed(1)}% (${flash.matchedIssues}/${flash.expectedIssues}) · ` +
        `violation precision ${pct(flash.violation.precision)} (${flash.violation.truePositive}/${flash.violation.total}) · ` +
        `noise on correct pages ${flash.correctPatternNoise.length}`,
    );
  }
  if (ocr?.skipped) console.log(`OCR layer: skipped (${ocr.skipped})`);
  else if (ocr) {
    console.log(
      `OCR layer: recall ${(ocr.recall * 100).toFixed(1)}% (${ocr.matchedIssues}/${ocr.expectedIssues}) · ` +
        `violation precision ${pct(ocr.violation.precision)} (${ocr.violation.truePositive}/${ocr.violation.total}) · ` +
        `noise on correct pages ${ocr.correctPatternNoise.length}`,
    );
  }
  if (native?.skipped) console.log(`Native layer: skipped (${native.skipped})`);
  else if (native) {
    for (const [platform, np] of Object.entries(native.platforms)) {
      if (!np) continue;
      console.log(
        `Native layer (${platform}): recall ${(np.recall * 100).toFixed(1)}% (${np.matchedIssues}/${np.expectedIssues}) · ` +
          `violation precision ${pct(np.violation.precision)} (${np.violation.truePositive}/${np.violation.total}) · ` +
          `noise on correct screens ${np.correctPatternNoise.length}`,
      );
    }
  }
  console.log(`Report: ${join(outDir, 'latest.md')}`);
}
