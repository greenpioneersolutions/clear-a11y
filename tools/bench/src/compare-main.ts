import { stat, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseCompareArgs } from './args.js';
import { compareExternal, comparisonToMarkdown, readExternalSnapshot } from './compare.js';

/** A `latest.json` path, or the `latest.json` inside a folder (an artifact download). */
async function resultFile(path: string): Promise<string> {
  const abs = resolve(path);
  return (await stat(abs)).isDirectory() ? join(abs, 'latest.json') : abs;
}

async function load(path: string, label: string) {
  const file = await resultFile(path);
  const json: unknown = JSON.parse(await readFile(file, 'utf-8'));
  return readExternalSnapshot(json, `${label} (${file})`);
}

/**
 * `bench:compare -- --base=<dir or latest.json> --head=<dir or latest.json>`: compares two external
 * benchmark results and prints markdown (or writes it to `--out`). Paths are relative to the
 * current directory. The external workflow runs it to compare a branch with main.
 */
async function main() {
  const args = parseCompareArgs(process.argv.slice(2));
  const base = await load(args.base, '--base');
  const head = await load(args.head, '--head');
  const md = comparisonToMarkdown(compareExternal(base, head), {
    baseLabel: args.baseLabel,
    headLabel: args.headLabel,
  });
  if (args.out) await writeFile(resolve(args.out), md);
  else process.stdout.write(md);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
