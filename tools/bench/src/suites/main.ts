import { join } from 'node:path';
import type { BenchArgs } from '../args.js';
import { gapsLine, writeResults } from '../seeded.js';
import { suiteConsoleLines, suiteToMarkdown } from './report.js';
import { runCriterionSuite } from './run.js';
import type { CriterionSuiteId } from './tools.js';

/**
 * `bench:run -- --suite=<criterion suite>`: runs every tool on the suite's pages and writes
 * `<out>/<suite id>/latest.{json,md}` (and `<label>.{json,md}` with `--label`).
 */
export async function runCriterionSuiteCli(
  id: CriterionSuiteId,
  args: BenchArgs,
  outDir: string,
): Promise<void> {
  const { run, expected } = await runCriterionSuite({
    id,
    ...(args.tools ? { tools: args.tools } : {}),
    ...(args.ibmEngine ? { ibmEngine: args.ibmEngine } : {}),
    ...(args.filter ? { filter: args.filter } : {}),
    ...(args.label ? { label: args.label } : {}),
    concurrency: args.concurrency,
    onPage: (tool, page, n) => console.log(`  ${tool} · ${page}: ${n} finding(s)`),
  });
  const dir = join(outDir, id);
  await writeResults(
    dir,
    args.label,
    JSON.stringify(run, null, 2) + '\n',
    suiteToMarkdown(run, expected),
  );
  console.log('');
  for (const line of suiteConsoleLines(run)) console.log(line);
  for (const t of run.tools)
    if (t.result?.gaps) console.log(`${t.name}: ${gapsLine(t.result.gaps)}`);
  if (run.notInSuite.length) {
    console.log(
      `Seeded pages with a ${run.suite.criterion} issue not in the suite yet: ${run.notInSuite.join(', ')}`,
    );
  }
  console.log(`Report: ${join(dir, 'latest.md')}`);
}
