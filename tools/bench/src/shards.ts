import type { ExpectedPage, Finding } from '@clear-a11y/core';
import {
  mergeGaps,
  scoreBenchmark,
  type BenchmarkGaps,
  type BenchmarkResult,
  type BenchmarkShard,
  type FlashBenchmarkResult,
  type NativeBenchmarkResult,
  type OcrBenchmarkResult,
  type PdfBenchmarkResult,
  type RepoBenchmarkResult,
  type SettledTargetSize,
} from '@clear-a11y/runner';
import {
  summarizeTabWalkTiming,
  type TabWalkTimingEntry,
  type TabWalkTimingSummary,
} from './tab-walk-timing.js';

/** Marks a file as a shard file, so `bench:merge` never mistakes another JSON file for one. */
export const SHARD_KIND = 'clear-a11y-bench-shard';
export const SHARD_VERSION = 1;

/** The options that decide which pages a run scans and what it reports. Every shard must agree. */
export interface ShardRunOptions {
  filter?: string;
  ai?: 'mock';
  engines?: string[];
}

/**
 * What one shard of a seeded benchmark run writes (`bench:run -- --shard=i/n`): the raw findings of
 * its pages, unscored, and its gap tally. Only shard 1 runs the repo, PDF and native layers, which
 * are scored on their own and carried over to the merged result as they are.
 */
export interface BenchShardFile {
  kind: typeof SHARD_KIND;
  version: typeof SHARD_VERSION;
  shard: BenchmarkShard;
  options: ShardRunOptions;
  /** The expected pages this shard scanned, in file order. */
  pages: string[];
  /** Findings keyed by fixture page, after the page-set passes. */
  findingsByPage: Record<string, Finding[]>;
  gaps: BenchmarkGaps;
  /**
   * axe-core target-size findings an engine-visual pass settled (ADR 0034), keyed by fixture page,
   * for the target-size disagreement list (#562). Never scored. Optional, so shard files written
   * before it still merge (their list then has no resolved rows).
   */
  targetSizeSettled?: Record<string, SettledTargetSize[]>;
  repo?: RepoBenchmarkResult;
  pdf?: PdfBenchmarkResult;
  flash?: FlashBenchmarkResult;
  ocr?: OcrBenchmarkResult;
  native?: NativeBenchmarkResult;
  /**
   * The shard's site scan wall time and the runner's Tab walk timing lines (#507). Optional, so
   * shard files written before it still merge; timing is never scored.
   */
  timing?: ShardTiming;
}

/** What a shard timed: its site scan and the Tab walk at 320 px and 200% text (#507). */
export interface ShardTiming {
  siteScanMs: number;
  /** Pages the shard scanned at the same time (`--concurrency`). */
  concurrency: number;
  tabWalk: TabWalkTimingEntry[];
}

/** File name of a shard's output, e.g. `shard-1-of-3.json`. */
export const shardFileName = (shard: BenchmarkShard) =>
  `shard-${shard.index}-of-${shard.total}.json`;

/** True for a parsed JSON value that claims to be a shard file. */
export const isShardFile = (json: unknown): json is BenchShardFile =>
  typeof json === 'object' && json !== null && (json as { kind?: unknown }).kind === SHARD_KIND;

/** The merged seeded result and the layers shard 1 carried. */
export interface MergedBenchmark {
  result: BenchmarkResult;
  options: ShardRunOptions;
  repo?: RepoBenchmarkResult;
  pdf?: PdfBenchmarkResult;
  flash?: FlashBenchmarkResult;
  ocr?: OcrBenchmarkResult;
  native?: NativeBenchmarkResult;
  /** The Tab walk timing of every shard together, when every shard recorded it (#507). */
  tabWalk?: TabWalkTimingSummary;
}

const sameOptions = (a: ShardRunOptions, b: ShardRunOptions) =>
  a.filter === b.filter &&
  a.ai === b.ai &&
  JSON.stringify(a.engines ?? null) === JSON.stringify(b.engines ?? null);

/**
 * Scores the shards of a seeded benchmark run as one run. `expected` is the whole expected list
 * (after the run's filter), in file order. The findings of every shard are joined page by page and
 * scored once with `scoreBenchmark`, so precision, recall and noise are computed on the whole page
 * set, never averaged over shards; the gap tallies are added up with `mergeGaps`. The result is
 * what one unsharded run over the same pages would have written.
 *
 * Throws when a shard is missing or repeated, the shards disagree about the split or the run's
 * options, or the shards' pages are not exactly the expected pages: a partial merge would report
 * lower recall as if the engines had missed the pages it lacks.
 */
export function mergeShards(
  expected: readonly ExpectedPage[],
  shards: readonly BenchShardFile[],
  options: { label?: string; now?: Date } = {},
): MergedBenchmark {
  const [first] = shards;
  if (!first) throw new Error('no shard files to merge');
  for (const s of shards) {
    if (s.version !== SHARD_VERSION) {
      throw new Error(
        `shard ${s.shard.index}/${s.shard.total} has format version ${s.version}, expected ${SHARD_VERSION}`,
      );
    }
    if (s.shard.total !== first.shard.total) {
      throw new Error(
        `shards disagree about the split: ${first.shard.index}/${first.shard.total} and ${s.shard.index}/${s.shard.total}`,
      );
    }
    if (!sameOptions(s.options, first.options)) {
      throw new Error(
        `shards ran with different options: ${JSON.stringify(first.options)} and ${JSON.stringify(s.options)}`,
      );
    }
  }
  const total = first.shard.total;
  const indexes = shards.map((s) => s.shard.index).sort((a, b) => a - b);
  const wanted = Array.from({ length: total }, (_, i) => i + 1);
  if (indexes.join(',') !== wanted.join(',')) {
    throw new Error(
      `expected shards ${wanted.join(', ')} of ${total} once each, got ${indexes.join(', ') || 'none'}`,
    );
  }

  const scanned = shards.flatMap((s) => s.pages);
  const want = new Set(expected.map((p) => p.page));
  const twice = scanned.filter((p, i) => scanned.indexOf(p) !== i);
  const extra = scanned.filter((p) => !want.has(p));
  const seen = new Set(scanned);
  const missing = [...want].filter((p) => !seen.has(p));
  if (twice.length || extra.length || missing.length) {
    const list = (xs: string[]) => xs.slice(0, 5).join(', ') + (xs.length > 5 ? ', ...' : '');
    throw new Error(
      'the shards do not cover the expected pages exactly once' +
        (missing.length ? `; not scanned: ${list(missing)}` : '') +
        (twice.length ? `; scanned twice: ${list(twice)}` : '') +
        (extra.length ? `; not expected: ${list(extra)}` : ''),
    );
  }

  // A finding is keyed by the page it was reported on, which is normally the scanned page but can
  // be a page of another shard: join the lists rather than replace them.
  const scored = scoreBenchmark(expected, findingsOfShards(shards), options);
  const carrier = shards.find((s) => s.repo || s.pdf || s.flash || s.ocr || s.native);
  const tabWalk = mergeTabWalkTiming(shards);
  return {
    result: { ...scored, gaps: mergeGaps(shards.map((s) => s.gaps)) },
    options: first.options,
    ...(carrier?.repo ? { repo: carrier.repo } : {}),
    ...(carrier?.pdf ? { pdf: carrier.pdf } : {}),
    ...(carrier?.flash ? { flash: carrier.flash } : {}),
    ...(carrier?.ocr ? { ocr: carrier.ocr } : {}),
    ...(carrier?.native ? { native: carrier.native } : {}),
    ...(tabWalk ? { tabWalk } : {}),
  };
}

/**
 * Every shard's findings, keyed by page. A finding is keyed by the page it was reported on, which
 * is normally the scanned page but can be a page of another shard: the lists are joined rather
 * than replaced, in shard order.
 */
export function findingsOfShards(shards: readonly BenchShardFile[]): Map<string, Finding[]> {
  const byPage = new Map<string, Finding[]>();
  for (const s of [...shards].sort((a, b) => a.shard.index - b.shard.index))
    for (const [page, findings] of Object.entries(s.findingsByPage))
      byPage.set(page, [...(byPage.get(page) ?? []), ...findings]);
  return byPage;
}

/**
 * Every shard's record of settled axe-core target-size findings (#562), keyed by page and joined
 * in shard order like `findingsOfShards`. Shards written before the record existed add nothing.
 */
export function settledOfShards(
  shards: readonly BenchShardFile[],
): Map<string, SettledTargetSize[]> {
  const byPage = new Map<string, SettledTargetSize[]>();
  for (const s of [...shards].sort((a, b) => a.shard.index - b.shard.index))
    for (const [page, records] of Object.entries(s.targetSizeSettled ?? {}))
      byPage.set(page, [...(byPage.get(page) ?? []), ...records]);
  return byPage;
}

/**
 * The Tab walk timing of all shards as one summary, with a row per shard (#507). Undefined unless
 * every shard recorded timing: a summary of some shards would read as the cost of the whole run.
 * The concurrency shown is the highest any shard used.
 */
export function mergeTabWalkTiming(
  shards: readonly BenchShardFile[],
): TabWalkTimingSummary | undefined {
  const timed = shards.flatMap((s) => (s.timing ? [{ index: s.shard.index, ...s.timing }] : []));
  if (!timed.length || timed.length !== shards.length) return undefined;
  return summarizeTabWalkTiming(
    timed.flatMap((t) => t.tabWalk),
    {
      concurrency: Math.max(...timed.map((t) => t.concurrency)),
      shards: timed.map((t) => ({ index: t.index, siteScanMs: t.siteScanMs, entries: t.tabWalk })),
    },
  );
}
