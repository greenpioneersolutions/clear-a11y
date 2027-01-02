import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  bypassDiagnosticToMarkdown,
  collectFixtureFindings,
  externalBenchmarkToMarkdown,
  externalExpectedPages,
  loadExternalSuites,
  runBypassDiagnostic,
  runFlashBenchmark,
  runExternalBenchmark,
  runNativeBenchmark,
  runOcrBenchmark,
  runPdfBenchmark,
  runRepoBenchmark,
  scoreBenchmark,
} from '@clear-a11y/runner';
import {
  findWorkspaceRoot,
  fixturesExpectedDir,
  fixturesExternalDir,
  fixturesExternalExpectedDir,
  fixturesFlashExpectedDir,
  fixturesNativeExpectedDir,
  fixturesNativeRecordedDir,
  fixturesOcrExpectedDir,
  fixturesPdfExpectedDir,
  fixturesPersonasFile,
  fixturesReposDir,
  fixturesSiteDir,
  recordingsDir,
} from '@clear-a11y/test-utils';
import { parseArgs, runsBypassDiagnostic, type BenchArgs } from './args.js';
import { planExternalRuns, separateSourceMarkdown, type ExternalRun } from './external-sources.js';
import {
  breakdownsToMarkdown,
  computeBreakdowns,
  insertAfterSection,
  loadExternalBreakdownIssues,
  loadSeededBreakdownIssues,
} from './breakdowns.js';
import {
  gapsLine,
  groupLines,
  logSeededSummary,
  pct,
  seededFiles,
  tierSummaryLine,
  writeResults,
  writeTargetSizeDisagreements,
} from './seeded.js';
import { runCriterionSuiteCli } from './suites/main.js';
import { SHARD_KIND, SHARD_VERSION, shardFileName, type BenchShardFile } from './shards.js';
import { createTabWalkTimingLog, summarizeTabWalkTiming } from './tab-walk-timing.js';
import { keyboardParityLine, summarizeKeyboardParity } from './keyboard-parity.js';
import {
  listTargetSizeDisagreements,
  targetSizeDisagreementsLine,
} from './target-size-disagreements.js';

/**
 * Test material we did not write: scored on its own, written to <out>/external/. Sources in
 * SEPARATE_SOURCES (#502) run on their own and write <out>/external/<id>/, outside the total.
 */
async function external(args: BenchArgs, outDir: string) {
  const all = (await loadExternalSuites(fixturesExternalExpectedDir())).map((s) => s.source.id);
  const runs = planExternalRuns(all, args);
  if (!runs.length)
    throw new Error(`no external source has pages matching --filter=${args.filter}`);
  for (const run of runs) await externalRun(args, outDir, run);
}

async function externalRun(args: BenchArgs, outDir: string, run: ExternalRun) {
  const separate = run.separate;
  if (separate) console.log(`\n${run.sources.join(', ')}, reported separately: ${separate}`);
  const { targetSize: targetSizeInputs, ...result } = await runExternalBenchmark({
    externalDir: fixturesExternalDir(),
    expectedDir: fixturesExternalExpectedDir(),
    sources: run.sources,
    label: args.label,
    filter: args.filter,
    concurrency: args.concurrency,
    only: args.engines,
    onPage: (page, n) => console.log(`  ${page}: ${n} finding(s)`),
    // Reporting only (#562): the target-size disagreement list's inputs, kept out of latest.json.
    collectTargetSize: !separate,
  });
  const dir = join(outDir, run.dir);
  // Reporting only (#562): 4.1.2 by kind and 1.3.2 by technique, Clear A11Y and the axe-core layer.
  const breakdowns = computeBreakdowns(
    await loadExternalBreakdownIssues(fixturesExternalExpectedDir()),
    result.overall,
  );
  const md = insertAfterSection(
    externalBenchmarkToMarkdown(result),
    'Recall by kind',
    breakdownsToMarkdown(breakdowns),
  );
  await writeResults(
    dir,
    args.label,
    JSON.stringify(
      {
        ...result,
        ...(separate ? { reportedSeparately: separate } : {}),
        ...(breakdowns ? { breakdowns } : {}),
      },
      null,
      2,
    ) + '\n',
    separate ? separateSourceMarkdown(md, run.sources.join(', '), separate) : md,
  );
  console.log('');
  for (const s of [
    ...result.sources.map((x) => ({
      name: separate ? `${x.source.id} (reported separately)` : x.source.id,
      r: x.result,
    })),
    ...(separate ? [] : [{ name: 'all external', r: result.overall }]),
  ]) {
    console.log(
      `${s.name}: recall ${pct(s.r.recall)} (${s.r.matchedIssues}/${s.r.expectedIssues}) · ` +
        `violation precision ${pct(s.r.violation.precision)} (${s.r.violation.truePositive}/${s.r.violation.total}) · ` +
        `noise on passing pages ${s.r.correctPatternPagesWithNoise ?? 0}/${s.r.correctPatternPages}`,
    );
  }
  // Each source's page groups (#187): W3C ACT objective and subjective rules.
  for (const x of result.sources)
    for (const line of groupLines(x.source.id, x.result)) console.log(line);
  const tierLine = tierSummaryLine(result.overall);
  if (tierLine) console.log(`${separate ? run.sources.join(', ') : 'all external'}: ${tierLine}`);
  if (result.overall.gaps) console.log(gapsLine(result.overall.gaps));
  // Reporting only (#562): where the two target-size rules disagree, in their own files.
  if (targetSizeInputs) {
    const suites = await loadExternalSuites(fixturesExternalExpectedDir(), run.sources);
    const targetSize = listTargetSizeDisagreements(
      targetSizeInputs.findingsByPage,
      externalExpectedPages(suites),
      targetSizeInputs.settledByPage,
    );
    await writeTargetSizeDisagreements(dir, targetSize);
    console.log(targetSizeDisagreementsLine(targetSize));
  }
  console.log(`Report: ${join(dir, 'latest.md')}`);
  if (!separate && runsBypassDiagnostic(args)) await bypassDiagnostic(args, dir);
}

/**
 * The unscored 2.4.1 diagnostic (#206 item 6): the ACT atomic rules for each bypass mechanism,
 * reported per mechanism apart from recall, to <out>/external/bypass-diagnostic.{json,md}.
 */
async function bypassDiagnostic(args: BenchArgs, dir: string) {
  const result = await runBypassDiagnostic({
    externalDir: fixturesExternalDir(),
    label: args.label,
    only: args.engines,
    onPage: (page, outcome) => console.log(`  act-rules/${page}: ${outcome}`),
  });
  await writeFile(join(dir, 'bypass-diagnostic.json'), JSON.stringify(result, null, 2) + '\n');
  await writeFile(join(dir, 'bypass-diagnostic.md'), bypassDiagnosticToMarkdown(result));
  for (const r of result.rows) {
    const passed = r.passed.verified + r.passed.silent + r.passed.asked + r.passed.flagged;
    const failed = r.failed.verified + r.failed.silent + r.failed.asked + r.failed.flagged;
    console.log(
      `2.4.1 diagnostic ${r.ruleId}: passed examples asked ${r.passed.asked + r.passed.flagged}/${passed} · ` +
        `failed examples caught ${r.failed.flagged + r.failed.asked}/${failed}`,
    );
  }
  console.log(`Diagnostic: ${join(dir, 'bypass-diagnostic.md')}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = findWorkspaceRoot();
  const outDir = isAbsolute(args.out) ? args.out : join(root, args.out);
  if (args.suite === 'external') return external(args, outDir);
  if (args.suite !== 'seeded') return runCriterionSuiteCli(args.suite, args, outDir);
  // Persona tasks for the fixture pages (deterministic planner, no AI needed).
  const personasFile = fixturesPersonasFile();
  const personas = existsSync(personasFile)
    ? (JSON.parse(await readFile(personasFile, 'utf-8')) as Record<string, unknown>)
    : undefined;
  // --ai=mock: the AI judges answer from synthetic recordings. Unmatched candidates get the mock's
  // "uncertain" answer, which is dropped here so it doesn't count as a needs-review question.
  const ai = args.ai
    ? {
        provider: 'mock' as const,
        recordingsDir: join(recordingsDir(), 'ai'),
        reportUncertain: false,
        maxCallsPerScan: 10_000,
      }
    : undefined;
  const config = {
    ...(ai ? { ai } : {}),
    ...(args.colorSchemes ? { colorSchemes: args.colorSchemes } : {}),
  };
  // The runner's Tab walk at 320 px and at 200% text logs its time per page view (#507).
  const timing = createTabWalkTimingLog();
  const siteStarted = Date.now();
  const site = await collectFixtureFindings({
    log: timing.log,
    ...(personas ? { personas } : {}),
    ...(Object.keys(config).length ? { config } : {}),
    siteDir: fixturesSiteDir(),
    expectedDir: fixturesExpectedDir(),
    label: args.label,
    filter: args.filter,
    ...(args.shard ? { shard: args.shard } : {}),
    concurrency: args.concurrency,
    only: args.engines,
    onPage: (page, n) => console.log(`  ${page}: ${n} finding(s)`),
  });
  const siteScanMs = Date.now() - siteStarted;
  // Wall time of the site scan, to compare runs with and without --color-schemes (#504).
  console.log(
    `Site scan: ${site.expected.length} page(s) in ${Math.round(siteScanMs / 1000)} s` +
      (args.colorSchemes ? ` (colour schemes: ${args.colorSchemes.join(', ')})` : ''),
  );
  // "N of M mouse-reachable states reached by keyboard" over the pages scanned (#193). Reporting
  // only; a sharded run prints its own shard's line.
  const parityLine = keyboardParityLine(summarizeKeyboardParity(site.keyboardParity));
  if (parityLine) console.log(parityLine);
  // The layers below are scored on their own. In a sharded run only shard 1 runs them.
  const layers = !args.shard || args.shard.index === 1;
  // Repo layer: static lint of fixtures/repos/*, scored separately (site numbers are unchanged).
  const repo =
    layers && (!args.filter || args.filter.startsWith('repos'))
      ? await runRepoBenchmark({
          reposDir: fixturesReposDir(),
          onRepo: (name, n) => console.log(`  repos/${name}: ${n} finding(s)`),
        })
      : undefined;
  // PDF layer: fixture PDFs linked from fixture pages, validated with veraPDF, scored separately.
  // Without veraPDF the section records why it was skipped (the site numbers are unchanged).
  const pdf =
    layers && (!args.filter || args.filter.startsWith('pdf'))
      ? await runPdfBenchmark({
          siteDir: fixturesSiteDir(),
          expectedDir: fixturesPdfExpectedDir(),
          onDocument: (doc, n) => console.log(`  ${doc}: ${n} finding(s)`),
        })
      : undefined;
  // Flash layer: the opt-in flash check (visual.flash, SC 2.3.1) on the pages of
  // fixtures/expected-flash, scored separately. The site scan leaves its barrier page out.
  const flash =
    layers && (!args.filter || args.filter.startsWith('flash'))
      ? await runFlashBenchmark({
          siteDir: fixturesSiteDir(),
          expectedDir: fixturesFlashExpectedDir(),
          onPage: (page, n) => console.log(`  ${page} (flash): ${n} finding(s)`),
        })
      : undefined;
  // OCR layer: the opt-in engine-ocr on the pages of fixtures/expected-ocr, scored separately. The
  // site scan leaves its barrier pages out (the site numbers are unchanged).
  const ocr =
    layers && (!args.filter || args.filter.startsWith('ocr'))
      ? await runOcrBenchmark({
          siteDir: fixturesSiteDir(),
          expectedDir: fixturesOcrExpectedDir(),
          onPage: (page, n) => console.log(`  ${page} (OCR): ${n} finding(s)`),
        })
      : undefined;
  // Native layer: recorded app screens scanned offline (no device), scored separately.
  // Without recordings the section records why it was skipped (the site numbers are unchanged).
  const native =
    layers && (!args.filter || args.filter.startsWith('native'))
      ? await runNativeBenchmark({
          recordedDir: fixturesNativeRecordedDir(),
          expectedDir: fixturesNativeExpectedDir(),
          onScreen: (platform, screen, n) =>
            console.log(`  native/${platform}/${screen}: ${n} finding(s)`),
        })
      : undefined;

  if (args.shard) {
    // Unscored: bench:merge scores every shard's findings together.
    const file: BenchShardFile = {
      kind: SHARD_KIND,
      version: SHARD_VERSION,
      shard: args.shard,
      options: {
        ...(args.filter ? { filter: args.filter } : {}),
        ...(args.ai ? { ai: args.ai } : {}),
        ...(args.engines ? { engines: args.engines } : {}),
      },
      pages: site.expected.map((p) => p.page),
      findingsByPage: Object.fromEntries(site.findingsByPage),
      gaps: site.gaps,
      targetSizeSettled: Object.fromEntries(site.targetSizeSettled),
      ...(repo ? { repo } : {}),
      ...(pdf ? { pdf } : {}),
      ...(flash ? { flash } : {}),
      ...(ocr ? { ocr } : {}),
      ...(native ? { native } : {}),
      timing: { siteScanMs, concurrency: args.concurrency, tabWalk: timing.entries },
    };
    await mkdir(outDir, { recursive: true });
    const path = join(outDir, shardFileName(args.shard));
    await writeFile(path, JSON.stringify(file) + '\n');
    console.log(
      `\nShard ${args.shard.index}/${args.shard.total}: scanned ${file.pages.length} page(s). ` +
        'Not scored on its own: `bench:merge` scores all shards together.',
    );
    console.log(`Shard file: ${path}`);
    return;
  }

  const result = {
    ...scoreBenchmark(site.expected, site.findingsByPage, { label: args.label }),
    gaps: site.gaps,
  };
  const tabWalk = summarizeTabWalkTiming(timing.entries, {
    concurrency: args.concurrency,
    siteScanMs,
  });
  // Reporting only (#562): never changes what matched.
  const breakdowns = computeBreakdowns(
    await loadSeededBreakdownIssues(fixturesExpectedDir()),
    result,
  );
  const targetSize = listTargetSizeDisagreements(
    site.findingsByPage,
    site.expected,
    site.targetSizeSettled,
  );
  const run = {
    result,
    repo,
    pdf,
    flash,
    ocr,
    native,
    ai: Boolean(ai),
    tabWalk,
    breakdowns,
    targetSize,
  };
  const { json, md } = seededFiles(run);
  await writeResults(outDir, args.label, json, md);
  await writeTargetSizeDisagreements(outDir, targetSize);
  logSeededSummary(run, outDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
