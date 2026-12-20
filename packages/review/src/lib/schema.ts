import { FindingSchema, type Finding } from '@clear-a11y/core';
import { z } from 'zod';

/**
 * A human verdict on one finding. Kept apart from the finding's tier (ADR 0004): a verdict never
 * changes a tier, and a finding is never removed because of a verdict.
 * - `confirmed`: the tester agrees this is a real barrier.
 * - `rejected`: the tester disagrees (a false positive). Kept as feedback, never deleted.
 * - `skipped`: the tester looked but did not decide.
 */
export const VERDICTS = ['confirmed', 'rejected', 'skipped'] as const;
export const VerdictValueSchema = z.enum(VERDICTS);
export type VerdictValue = z.infer<typeof VerdictValueSchema>;

export const VerdictSchema = z.object({
  findingId: z.string().min(1),
  verdict: VerdictValueSchema,
  note: z.string().optional(),
  /** ISO time of the latest decision. */
  decidedAt: z.string(),
  /** Time the item was on screen before each decision, summed over visits (milliseconds). */
  timeSpentMs: z.number().int().nonnegative(),
  /** `live`: decided on the live page. `import`: read from the HTML report's answers file. */
  source: z.enum(['live', 'import']),
  /**
   * Set when the verdict belongs to a group decision (#177): `key` is the instance key of the
   * group, the key of `ReviewSession.groups`. `applied: true` means the verdict was copied from the
   * group decision and the tester did not see this instance; `false` means the tester judged this
   * instance itself (the group's representative or a spot-check).
   */
  group: z.object({ key: z.string().min(1), applied: z.boolean() }).optional(),
});
export type Verdict = z.infer<typeof VerdictSchema>;

/**
 * How a verdict on a group's representative reaches the other instances of the same problem:
 * - `all`: every other instance gets the same verdict.
 * - `spot-check`: every other instance but two gets it; those two are opened to check it.
 * - `one-by-one`: only the representative is decided; every instance is queued on its own.
 */
export const GROUP_MODES = ['all', 'spot-check', 'one-by-one'] as const;
export const GroupModeSchema = z.enum(GROUP_MODES);
export type GroupMode = z.infer<typeof GroupModeSchema>;

/**
 * A tester's decision for one group of findings that share an instance key (the same problem
 * repeated across pages and components). Each instance still gets its own `Verdict`, pointing
 * here through `Verdict.group`, so reports and calibration stay per finding (ADR 0019).
 */
export const GroupDecisionSchema = z.object({
  /** The instance key (`instanceKey` in `@clear-a11y/core`). */
  key: z.string().min(1),
  ruleId: z.string(),
  /** The finding the tester judged for the group. */
  representative: z.string().min(1),
  /** The representative's verdict, applied to the other instances in `all` and `spot-check`. */
  verdict: z.enum(['confirmed', 'rejected']),
  note: z.string().optional(),
  mode: GroupModeSchema,
  /** Every in-scope finding of the group when it was decided, the representative first. */
  members: z.array(z.string()),
  /** Instances opened to check the decision (`spot-check` mode). */
  spotChecks: z.array(z.string()),
  decidedAt: z.string(),
  /**
   * The spot-check whose verdict differed. The applied verdicts were then withdrawn and the
   * group switched to `one-by-one`.
   */
  overruledBy: z.string().optional(),
});
export type GroupDecision = z.infer<typeof GroupDecisionSchema>;

/** One stretch of live reviewing (from opening the browser to closing it). */
export const ReviewRunSchema = z.object({
  startedAt: z.string(),
  endedAt: z.string(),
});
export type ReviewRun = z.infer<typeof ReviewRunSchema>;

export const REVIEW_SESSION_FORMAT = 'clear-a11y-review-session' as const;

export const ReviewSessionSchema = z.object({
  format: z.literal(REVIEW_SESSION_FORMAT),
  version: z.literal(1),
  id: z.string().regex(/^[A-Za-z0-9._-]+$/),
  tester: z.string().min(1),
  /** The scan this session reviews. `report` is the path as given (never made absolute). */
  source: z.object({
    report: z.string(),
    tool: z.object({ name: z.string(), version: z.string() }),
    scannedAt: z.string(),
    targets: z.array(z.string()),
  }),
  /** Page URLs in scope. Findings on other pages are kept in the session but not queued. */
  scope: z.object({ pages: z.array(z.string()) }),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Snapshot of the report's findings, so the session survives the report being moved. */
  findings: z.array(FindingSchema),
  /** Verdicts keyed by finding id. */
  verdicts: z.record(z.string(), VerdictSchema),
  /** Group decisions keyed by instance key. Optional: sessions from before #177 have none. */
  groups: z.record(z.string(), GroupDecisionSchema).optional(),
  /** Issues the tester logged themselves (engine "human"). */
  manual: z.array(FindingSchema),
  runs: z.array(ReviewRunSchema),
  /** The item shown last, so a resumed session starts there. */
  cursor: z.string().optional(),
});
export type ReviewSession = z.infer<typeof ReviewSessionSchema>;

/** Where a queued finding stands in its group of instances (findings sharing an instance key). */
export interface QueueGroup {
  /** The instance key. */
  key: string;
  /** In-scope findings with this key, this one included. Always 2 or more. */
  instances: number;
  /** Distinct pages they are on. */
  pages: number;
  /**
   * `representative`: judged for the whole group. `spot-check`: opened to check a group decision.
   * `member`: queued on its own because the group is judged one by one.
   */
  role: 'representative' | 'spot-check' | 'member';
  decision?: GroupDecision;
}

/** A queued finding plus the verdict it has so far. */
export interface QueueItem {
  finding: Finding;
  verdict?: Verdict;
  /** Set when other in-scope findings share its instance key. */
  group?: QueueGroup;
}
