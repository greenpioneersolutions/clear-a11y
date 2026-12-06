import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  benchmarkToMarkdown,
  nativeBenchmarkToMarkdown,
  pdfBenchmarkToMarkdown,
  repoBenchmarkToMarkdown,
  runFixtureBenchmark,
  runNativeBenchmark,
  runPdfBenchmark,
  runRepoBenchmark,
} from '@clear-a11y/runner';
import {
  findWorkspaceRoot,
  fixturesExpectedDir,
  fixturesNativeExpectedDir,
  fixturesNativeRecordedDir,
  fixturesPdfExpectedDir,
  fixturesPersonasFile,
  fixturesReposDir,
  fixturesSiteDir,
  recordingsDir,
} from '@clear-a11y/test-utils';
import { parseArgs } from './args.js';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = findWorkspaceRoot();
  const outDir = isAbsolute(args.out) ? args.out : join(root, args.out);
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
  const result = await runFixtureBenchmark({
    ...(personas ? { personas } : {}),
    ...(ai ? { config: { ai } } : {}),
    siteDir: fixturesSiteDir(),
    expectedDir: fixturesExpectedDir(),
    label: args.label,
    filter: args.filter,
    concurrency: args.concurrency,
    only: args.engines,
    onPage: (page, n) => console.log(`  ${page}: ${n} finding(s)`),
  });
  // Repo layer: static lint of fixtures/repos/*, scored separately (site numbers are unchanged).
  const repo =
    !args.filter || args.filter.startsWith('repos')
      ? await runRepoBenchmark({
          reposDir: fixturesReposDir(),
          onRepo: (name, n) => console.log(`  repos/${name}: ${n} finding(s)`),
        })
      : undefined;
  // PDF layer: fixture PDFs linked from fixture pages, validated with veraPDF, scored separately.
  // Without veraPDF the section records why it was skipped (the site numbers are unchanged).
  const pdf =
    !args.filter || args.filter.startsWith('pdf')
      ? await runPdfBenchmark({
          siteDir: fixturesSiteDir(),
          expectedDir: fixturesPdfExpectedDir(),
          onDocument: (doc, n) => console.log(`  ${doc}: ${n} finding(s)`),
        })
      : undefined;
  // Native layer: recorded app screens scanned offline (no device), scored separately.
  // Without recordings the section records why it was skipped (the site numbers are unchanged).
  const native =
    !args.filter || args.filter.startsWith('native')
      ? await runNativeBenchmark({
          recordedDir: fixturesNativeRecordedDir(),
          expectedDir: fixturesNativeExpectedDir(),
          onScreen: (platform, screen, n) =>
            console.log(`  native/${platform}/${screen}: ${n} finding(s)`),
        })
      : undefined;
  const json =
    JSON.stringify(
      {
        ...result,
        ...(repo ? { repo } : {}),
        ...(pdf ? { pdf } : {}),
        ...(native ? { native } : {}),
      },
      null,
      2,
    ) + '\n';
  const aiNote = ai
    ? '\n> AI layer: mock provider answering from the synthetic recordings in `packages/test-utils/recordings/ai/`. This measures the plumbing (candidate selection, mapping, hardening), not model quality.\n'
    : '';
  const md =
    benchmarkToMarkdown(result).replace(/\n\n/, `\n${aiNote}\n`) +
    (repo ? `\n${repoBenchmarkToMarkdown(repo)}` : '') +
    (pdf ? `\n${pdfBenchmarkToMarkdown(pdf)}` : '') +
    (native ? `\n${nativeBenchmarkToMarkdown(native)}` : '');
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'latest.json'), json);
  await writeFile(join(outDir, 'latest.md'), md);
  if (args.label) {
    await writeFile(join(outDir, `${args.label}.json`), json);
    await writeFile(join(outDir, `${args.label}.md`), md);
  }
  const p = result.violation.precision;
  console.log(
    `\nRecall ${(result.recall * 100).toFixed(1)}% (${result.matchedIssues}/${result.expectedIssues}) · ` +
      `violation precision ${p === null ? 'n/a' : (p * 100).toFixed(1) + '%'} (${result.violation.truePositive}/${result.violation.total}) · ` +
      `noise on correct pages ${result.correctPatternNoise.length}`,
  );
  if (repo) {
    const rp = repo.violation.precision;
    console.log(
      `Repo layer: recall ${(repo.recall * 100).toFixed(1)}% (${repo.matchedIssues}/${repo.expectedIssues}) · ` +
        `violation precision ${rp === null ? 'n/a' : (rp * 100).toFixed(1) + '%'} (${repo.violation.truePositive}/${repo.violation.total}) · ` +
        `noise in correct files ${repo.correctFileNoise.length}`,
    );
  }
  if (pdf?.skipped) console.log(`PDF layer: skipped (${pdf.skipped})`);
  else if (pdf) {
    const pp = pdf.violation.precision;
    console.log(
      `PDF layer: recall ${(pdf.recall * 100).toFixed(1)}% (${pdf.matchedIssues}/${pdf.expectedIssues}) · ` +
        `violation precision ${pp === null ? 'n/a' : (pp * 100).toFixed(1) + '%'} (${pdf.violation.truePositive}/${pdf.violation.total}) · ` +
        `noise in correct PDFs ${pdf.correctPatternNoise.length}`,
    );
  }
  if (native?.skipped) console.log(`Native layer: skipped (${native.skipped})`);
  else if (native) {
    for (const [platform, p] of Object.entries(native.platforms)) {
      if (!p) continue;
      const np = p.violation.precision;
      console.log(
        `Native layer (${platform}): recall ${(p.recall * 100).toFixed(1)}% (${p.matchedIssues}/${p.expectedIssues}) · ` +
          `violation precision ${np === null ? 'n/a' : (np * 100).toFixed(1) + '%'} (${p.violation.truePositive}/${p.violation.total}) · ` +
          `noise on correct screens ${p.correctPatternNoise.length}`,
      );
    }
  }
  console.log(`Report: ${join(outDir, 'latest.md')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
