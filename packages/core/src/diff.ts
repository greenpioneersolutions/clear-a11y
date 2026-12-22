import { z } from 'zod';
import { familyOfEngine, optInFamilyOf } from './analytics.js';
import { FindingListSchema, TIERS, type Finding, type Tier } from './finding.js';
import type { IncompletePage, IncompletePageReason, ScanResult } from './report.js';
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
   * errored there or did not finish there (its time budget, a cap on its rule, or another gap of
   * an opt-in engine). These are neither fixed nor recurring.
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

/**
 * Engines that run only in a page view's `default` state but tag their findings with the states
 * they open (engine-states: `form-empty#signup`, `disclosure:open#faq`). An error or
 * `incompletePages` entry of such an engine on `default` covers every state of that url and
 * viewport (ADR 0026).
 */
export const DEFAULT_STATE_ONLY_ENGINES: readonly string[] = ['engine-states'];

/** A stop entry: a `ScanError` or an `incompletePages` entry (only the latter has a `ruleId`). */
export type StopEntry = Pick<IncompletePage, 'url' | 'state' | 'viewport' | 'engine'> & {
  ruleId?: string;
};

/** The opt-in family of a finding: from its engine name, or else from its rule-id prefix. */
const familyOfFinding = (f: Finding) => familyOfEngine(f.engine) ?? optInFamilyOf(f.ruleId);

/**
 * True when the stop entry (an engine error or an `incompletePages` entry) covers `f`, so the run
 * did not really look for `f` again (ADR 0026). All of these hold:
 * - Page view: the same url and viewport, and the same state. An entry of a
 *   `DEFAULT_STATE_ONLY_ENGINES` engine on `default` matches any state.
 * - Engine: the same engine, or both in the same opt-in family (an `ai-judges` error covers an
 *   `ai-alt-text` finding, a `persona` entry a `persona-keyboard-only` finding).
 * - Rule: the entry has no `ruleId`, or the same rule id as `f`.
 */
export function stopCoversFinding(entry: StopEntry, f: Finding): boolean {
  if (entry.url !== f.page.url || entry.viewport !== f.page.viewport) return false;
  const anyState = entry.state === 'default' && DEFAULT_STATE_ONLY_ENGINES.includes(entry.engine);
  if (!anyState && entry.state !== f.page.state) return false;
  if (entry.engine !== f.engine) {
    const family = familyOfEngine(entry.engine);
    if (!family || family !== familyOfFinding(f)) return false;
  }
  return entry.ruleId === undefined || entry.ruleId === f.ruleId;
}

/**
 * Why the engine that produced `f` did not finish on `f`'s page, state and viewport in `run`, by
 * `stopCoversFinding`: `error` when it failed there (`errors`), otherwise the reason of the first
 * covering `incompletePages` entry (`time-budget`, `cap`, `incomplete` or `too-little-text`,
 * ADR 0026). An error wins
 * over the reasons. `undefined` when nothing covers `f`.
 */
export function engineStoppedOn(
  run: Pick<ScanResult, 'errors' | 'incompletePages'>,
  f: Finding,
): 'error' | IncompletePageReason | undefined {
  if (run.errors.some((e) => stopCoversFinding(e, f))) return 'error';
  return (run.incompletePages ?? []).find((e) => stopCoversFinding(e, f))?.reason;
}

/**
 * True when `run` looked again at the place `f` was found: the same page, state and viewport
 * loaded without error, and no engine error or `incompletePages` entry covers `f`
 * (`engineStoppedOn`).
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

/**
 * Ids of findings folded into `f` (`evidence.data.foldedIds`): a repo scan folds the repo rule's
 * finding on an element into the runtime finding that proves the same change of context
 * (`linkHandlerSources` in `@clear-a11y/repo`). The folded barrier is still reported, by `f`.
 */
export function foldedIdsOf(f: Pick<Finding, 'evidence'>): string[] {
  const v = f.evidence.data?.['foldedIds'];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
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
 * same engine, and that engine finished there (`coversFinding`); otherwise it is listed as
 * `unverified`, so a partial re-scan (watch mode, a crawl that found fewer pages, a page that timed
 * out, an engine cut short by its time budget or a cap) never claims a fix it did not see.
 * A baseline finding whose id a current finding lists in `evidence.data.foldedIds` is still
 * reported (folded into that finding): it is not fixed, and that finding counts as recurring.
 * Pass `undefined` as the baseline for a first run. Pure; each list is sorted by severity.
 */
export function diffScans(baseline: ScanResult | undefined, current: ScanResult): RunDiff {
  const before = byId(baseline?.findings ?? []);
  const after = byId(current.findings);
  const added: Finding[] = [];
  const recurring: Finding[] = [];
  const fixed: Finding[] = [];
  const unverified: Finding[] = [];
  // A baseline finding folded into a current one is still reported: not fixed, and the finding
  // that holds it now is not new.
  const folded = new Set([...after.values()].flatMap(foldedIdsOf));
  for (const [id, f] of after)
    (before.has(id) || foldedIdsOf(f).some((x) => before.has(x)) ? recurring : added).push(f);
  for (const [id, f] of before) {
    if (after.has(id) || folded.has(id)) continue;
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
