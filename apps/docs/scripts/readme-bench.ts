/**
 * Writes the README's `<!-- BENCH:START -->` ... `<!-- BENCH:END -->` block from the committed
 * `bench-results/` (`nx run docs:readme-bench`), with the same reader and numbers as the docs site
 * (#218), so the two can't disagree.
 *
 *   node scripts/readme-bench.ts           rewrite the block
 *   node scripts/readme-bench.ts --check   exit 1 when the block is out of date, change nothing
 *
 * Run it in the benchmark refresh PR (CONTRIBUTING.md, "Avoiding merge conflicts"), never in a
 * feature PR. The README is formatted with the repo's Prettier config, so `format:check` stays green.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { buildBenchData, renderReadmeBench, replaceReadmeBench } from './lib/bench-data.ts';
import { readBenchFiles } from './lib/bench-files.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const readmePath = join(repoRoot, 'README.md');
const check = process.argv.includes('--check');

async function main(): Promise<void> {
  const { files, problems } = await readBenchFiles(repoRoot);
  if (!files || problems.length > 0) {
    process.stderr.write(
      `docs:readme-bench found ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}\n`,
    );
    process.exitCode = 1;
    return;
  }
  const current = await readFile(readmePath, 'utf-8');
  const next = await format(replaceReadmeBench(current, renderReadmeBench(buildBenchData(files))), {
    ...(await resolveConfig(readmePath)),
    filepath: readmePath,
  });
  if (check) {
    if (next !== current) {
      process.stderr.write(
        'The README BENCH block does not match bench-results/. Run `pnpm nx run docs:readme-bench` in a benchmark refresh PR.\n',
      );
      process.exitCode = 1;
    } else process.stdout.write('The README BENCH block matches bench-results/.\n');
    return;
  }
  if (next === current) {
    process.stdout.write('README BENCH block already up to date.\n');
    return;
  }
  await writeFile(readmePath, next);
  process.stdout.write('Rewrote the README BENCH block from bench-results/.\n');
}

await main();
