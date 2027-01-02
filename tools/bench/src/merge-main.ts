import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { loadExpected } from '@clear-a11y/runner';
import { findWorkspaceRoot, fixturesExpectedDir } from '@clear-a11y/test-utils';
import { parseMergeArgs } from './args.js';
import { computeBreakdowns, loadSeededBreakdownIssues } from './breakdowns.js';
import {
  logSeededSummary,
  seededFiles,
  writeResults,
  writeTargetSizeDisagreements,
} from './seeded.js';
import {
  findingsOfShards,
  isShardFile,
  mergeShards,
  settledOfShards,
  type BenchShardFile,
} from './shards.js';
import { listTargetSizeDisagreements } from './target-size-disagreements.js';

/** Every `shard-*.json` under `dir` (artifact downloads may nest them in folders). */
async function shardFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && e.name.startsWith('shard-') && e.name.endsWith('.json'))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

/**
 * `bench:merge -- --from=<dir>`: scores the shard files of a sharded seeded run together and writes
 * `latest.{json,md}` exactly as an unsharded `bench:run` would.
 */
async function main() {
  const args = parseMergeArgs(process.argv.slice(2));
  const root = findWorkspaceRoot();
  const from = isAbsolute(args.from) ? args.from : join(root, args.from);
  const outDir = isAbsolute(args.out) ? args.out : join(root, args.out);
  const shards: BenchShardFile[] = [];
  for (const file of await shardFiles(from)) {
    const json: unknown = JSON.parse(await readFile(file, 'utf-8'));
    if (!isShardFile(json)) throw new Error(`${file} is not a bench shard file`);
    shards.push(json);
    console.log(
      `  ${file}: shard ${json.shard.index}/${json.shard.total}, ${json.pages.length} page(s)`,
    );
  }
  if (!shards.length) throw new Error(`no shard-*.json files under ${from}`);
  const filter = shards[0]?.options.filter;
  const expected = (await loadExpected(fixturesExpectedDir())).filter(
    (p) => !filter || p.page.startsWith(filter),
  );
  const merged = mergeShards(expected, shards, { label: args.label });
  // Reporting only (#562): never changes what matched.
  const breakdowns = computeBreakdowns(
    await loadSeededBreakdownIssues(fixturesExpectedDir()),
    merged.result,
  );
  const targetSize = listTargetSizeDisagreements(
    findingsOfShards(shards),
    expected,
    settledOfShards(shards),
  );
  const run = {
    result: merged.result,
    repo: merged.repo,
    pdf: merged.pdf,
    flash: merged.flash,
    ocr: merged.ocr,
    native: merged.native,
    ai: merged.options.ai === 'mock',
    ...(merged.tabWalk ? { tabWalk: merged.tabWalk } : {}),
    ...(breakdowns ? { breakdowns } : {}),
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
