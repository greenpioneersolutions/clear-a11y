import { pageSets } from './page-sets.js';

/** One of `total` parts of a benchmark run, counted from 1 (`--shard=2/3`). */
export interface BenchmarkShard {
  index: number;
  total: number;
}

/** Throws unless `index` and `total` are whole numbers with 1 <= index <= total. */
export function assertShard(shard: BenchmarkShard): void {
  const { index, total } = shard;
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
    throw new Error(`a shard is <index>/<total> with 1 <= index <= total, got ${index}/${total}`);
  }
}

/**
 * The expected pages one shard of a benchmark run scans, in their original order. Pure and
 * deterministic: every shard computes the same split from the same expected list, so the shards
 * need no planning step and together scan every page exactly once.
 *
 * A fixture page set (the pages in a folder inside an area, see `pageSets`) stays in one shard, so
 * the checks that compare a set's pages see all of them. The units (each set, and each page outside
 * a set) are dealt out in file order, unit `i` to shard `i % total`, which spreads every area over
 * all shards instead of giving one shard all the slow pages of an area.
 */
export function shardExpected<T extends { page: string }>(
  expected: readonly T[],
  shard: BenchmarkShard,
): T[] {
  assertShard(shard);
  const setOf = new Map<string, string>();
  for (const [dir, pages] of pageSets(expected)) for (const p of pages) setOf.set(p, dir);
  const unitIndex = new Map<string, number>();
  const mine: T[] = [];
  for (const p of expected) {
    const unit = setOf.get(p.page) ?? `page:${p.page}`;
    if (!unitIndex.has(unit)) unitIndex.set(unit, unitIndex.size);
    if ((unitIndex.get(unit) as number) % shard.total === shard.index - 1) mine.push(p);
  }
  return mine;
}
