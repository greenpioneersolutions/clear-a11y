/**
 * Reads the committed `bench-results/` (#218). The only place the docs app, its marketing pages and
 * the README's BENCH block read benchmark results from; the numbers are derived in bench-data.ts.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BENCH_FILES,
  isHistoryFile,
  parseBenchmarkFile,
  parseExternalFile,
  type BenchFileKey,
  type BenchFiles,
  type HistoryEntry,
} from './bench-data.ts';

export interface ReadBench {
  /** Undefined when `bench-results/latest.json` is missing or invalid (see `problems`). */
  files?: BenchFiles;
  /** One line per missing required file or invalid file, prefixed with its path from the repo root. */
  problems: string[];
}

/**
 * Reads and validates every benchmark file under `<repoRoot>/bench-results/`. Optional files that
 * don't exist are left out; a file that exists but doesn't parse is a problem, never skipped.
 */
export async function readBenchFiles(repoRoot: string): Promise<ReadBench> {
  const dir = join(repoRoot, 'bench-results');
  const problems: string[] = [];

  async function load<T>(
    rel: string,
    parse: (json: unknown) => { ok: true; value: T } | { ok: false; error: string },
  ): Promise<T | undefined> {
    const file = join(dir, rel);
    if (!existsSync(file)) return undefined;
    let json: unknown;
    try {
      json = JSON.parse(await readFile(file, 'utf-8'));
    } catch (e) {
      problems.push(`bench-results/${rel}: not valid JSON (${(e as Error).message}).`);
      return undefined;
    }
    const parsed = parse(json);
    if (!parsed.ok) problems.push(`bench-results/${rel}: ${parsed.error}`);
    return parsed.ok ? parsed.value : undefined;
  }
  const seeded = (key: BenchFileKey) => load(BENCH_FILES[key], parseBenchmarkFile);
  const external = (key: BenchFileKey) => load(BENCH_FILES[key], parseExternalFile);

  const latest = await seeded('latest');
  if (!existsSync(join(dir, BENCH_FILES.latest)))
    problems.push('bench-results/latest.json is missing: run `pnpm nx run bench:run`.');

  const history: HistoryEntry[] = [];
  if (existsSync(dir))
    for (const name of (await readdir(dir)).sort()) {
      const base = name.replace(/\.json$/, '');
      if (!name.endsWith('.json') || !isHistoryFile(base)) continue;
      const result = await load(name, parseBenchmarkFile);
      if (result) history.push({ name: base, result });
    }

  // Read every file before deciding, so one bad latest.json doesn't hide problems in the others.
  const optional = {
    ...defined('final', await seeded('final')),
    ...defined('axeOnly', await seeded('axeOnly')),
    ...defined('baseline', await seeded('baseline')),
    ...defined('aiMock', await seeded('aiMock')),
    ...defined('external', await external('external')),
    ...defined('externalAxeOnly', await external('externalAxeOnly')),
  };
  const files: BenchFiles | undefined = latest && { latest, history, ...optional };
  return { ...(files ? { files } : {}), problems };
}

/** `{ [key]: value }`, or nothing when value is undefined (exactOptionalPropertyTypes). */
const defined = <K extends string, V>(key: K, value: V | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;
