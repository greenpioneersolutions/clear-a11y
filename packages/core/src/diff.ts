import { z } from 'zod';
import { FindingListSchema, TIERS, type Finding, type Tier } from './finding.js';
import type { ScanResult } from './report.js';
import { TIER_RANK } from './tiers.js';

export const RUN_DIFF_SCHEMA_VERSION = 1 as const;

/** How a finding changed between two runs. */
export const DIFF_STATUSES = ['new', 'fixed', 'recurring'] as const;
export type DiffStatus = (typeof DIFF_STATUSES)[number];

const TierCountsSchema = z.object({
  violation: z.number().int(),
  likely: z.number().int(),
  'needs-review': z.number().int(),
});
export type TierCounts = z.infer<typeof TierCountsSchema>;

const RunRefSchema = z.object({
  startedAt: z.string(),
  finishedAt: z.string(),
  targets: z.array(z.string()),
});
export type RunRef = z.infer<typeof RunRefSchema>;

export const RunDiffSummarySchema = z.object({
  new: z.number().int(),
  fixed: z.number().int(),
  recurring: z.number().int(),
  /** Baseline findings the current run could not check again (see `RunDiff.unverified`). */
  unverified: z.number().int(),
  newByTier: TierCountsSchema,
  fixedByTier: TierCountsSchema,
});
export type RunDiffSummary = z.infer<typeof RunDiffSummarySchema>;

/** What changed between two scans of the same site or repo, matched by stable finding id. */
export const RunDiffSchema = z.object({
  schemaVersion: z.literal(RUN_DIFF_SCHEMA_VERSION),
  /** The earlier run. Absent for a first run: every finding is then `new`. */
  baseline: RunRefSchema.optional(),
  current: RunRefSchema,
  /** In the current run, not in the baseline. */
  new: FindingListSchema,
  /** In the baseline, gone from the current run, and the current run checked the same place. */
  fixed: FindingListSchema,
  /** In both runs (the current run's copy). */
  recurring: FindingListSchema,
  /**
   * In the baseline, absent now, but the current run did not check the same place again: the
   * page, state or viewport was not scanned, the page failed to load, or the engine that found it
   * errored there or ran out of its time budget there. These are neither fixed nor recurring.
   */
  unverified: FindingListSchema,
  summary: RunDiffSummarySchema,
});
export type RunDiff = z.infer<typeof RunDiffSchema>;

const runRef = (r: ScanResult): RunRef => ({
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  targets: r.targets,
});

const pageKey = (url: string, state: string, viewport: string) => `${viewport} ${state} ${url}`;

/**
 * Why the engine that produced `f` did not finish on `f`'s page, state and viewport in `run`:
 * `error` when it failed there (`errors`), `time-budget` when it stopped early on its time budget
 * (`incompletePages`, ADR 0026). `undefined` when neither happened.
 */
export function engineStoppedOn(
  run: Pick<ScanResult, 'errors' | 'incompletePages'>,
  f: Finding,
): 'error' | 'time-budget' | undefined {
  const key = pageKey(f.page.url, f.page.state, f.page.viewport);
  const here = (e: { engine: string; url: string; state: string; viewport: string }) =>
    e.engine === f.engine && pageKey(e.url, e.state, e.viewport) === key;
  if (run.errors.some(here)) return 'error';
  if ((run.incompletePages ?? []).some(here)) return 'time-budget';
  return undefined;
}

/**
 * True when `run` looked again at the place `f` was found: the same page, state and viewport
 * loaded without error, and the engine that produced `f` neither failed there nor stopped early
 * on its time budget (`engineStoppedOn`).
 */
export function coversFinding(run: ScanResult, f: Finding): boolean {
  const scanned = run.pages.some(
    (p) =>
      p.url === f.page.url &&
      p.viewport === f.page.viewport &&
      !p.error &&
      p.states.includes(f.page.state),
  );
  return scanned && !engineStoppedOn(run, f);
}

const byId = (findings: readonly Finding[]) => {
  const map = new Map<string, Finding>();
  for (const f of findings) if (!map.has(f.id)) map.set(f.id, f);
  return map;
};

const compare = (a: Finding, b: Finding) =>
  TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
  a.page.url.localeCompare(b.page.url) ||
  a.target.selector.localeCompare(b.target.selector) ||
  a.ruleId.localeCompare(b.ruleId) ||
  a.id.localeCompare(b.id);

const countTiers = (findings: readonly Finding[]): TierCounts => {
  const counts = Object.fromEntries(TIERS.map((t) => [t, 0])) as Record<Tier, number>;
  for (const f of findings) counts[f.tier]++;
  return counts;
};

/**
 * Compares two scan results by finding id (a stable hash of rule, target, page, state and
 * viewport): findings are `new`, `fixed` or `recurring`. A baseline finding that is missing now
 * only counts as fixed when the current run checked the same page, state and viewport with the
 * same engine, and that engine finished there; otherwise it is listed as `unverified`, so a
 * partial re-scan (watch mode, a crawl that found fewer pages, a page that timed out, an engine
 * cut short by its time budget) never claims a fix it did not see.
 * Pass `undefined` as the baseline for a first run. Pure; each list is sorted by severity.
 */
export function diffScans(baseline: ScanResult | undefined, current: ScanResult): RunDiff {
  const before = byId(baseline?.findings ?? []);
  const after = byId(current.findings);
  const added: Finding[] = [];
  const recurring: Finding[] = [];
  const fixed: Finding[] = [];
  const unverified: Finding[] = [];
  for (const [id, f] of after) (before.has(id) ? recurring : added).push(f);
  for (const [id, f] of before) {
    if (after.has(id)) continue;
    (coversFinding(current, f) ? fixed : unverified).push(f);
  }
  for (const list of [added, recurring, fixed, unverified]) list.sort(compare);
  return {
    schemaVersion: RUN_DIFF_SCHEMA_VERSION,
    ...(baseline ? { baseline: runRef(baseline) } : {}),
    current: runRef(current),
    new: added,
    fixed,
    recurring,
    unverified,
    summary: {
      new: added.length,
      fixed: fixed.length,
      recurring: recurring.length,
      unverified: unverified.length,
      newByTier: countTiers(added),
      fixedByTier: countTiers(fixed),
    },
  };
}
