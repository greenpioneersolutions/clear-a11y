import { FindingSchema, type Finding } from '@clear-a11y/core';
import { z } from 'zod';
import type { PageGallery } from './gallery.js';
import { ReviewSampleSchema } from './sample.js';
import { PageTitleRowSchema } from './titles.js';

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
   *
   * An images-of-text gallery (#210 item 5) uses the same field with its own key (`gallery:`
   * prefix, `galleryKey` in gallery.ts), which has no entry in `ReviewSession.groups`: every image
   * gets its own answer. `applied: false` for the images shown in the gallery, `applied: true` for
   * the same image on another page that got the answer without being shown.
   */
  group: z.object({ key: z.string().min(1), applied: z.boolean() }).optional(),
  /**
   * Set when the verdict was carried forward from an earlier review session (#178) because the
   * finding's id, instance key and evidence had not changed. `session` and `tester` name the
   * session where a person gave the verdict (the first one, when it was carried more than once);
   * `decidedAt` stays the time they gave it. Deciding the item again replaces the verdict, so a
   * verdict with `carried` was never seen in this session.
   *
   * `fromGroup: true` (#177): the verdict was filled in from an earlier group decision for the
   * same problem (same instance key), not from an earlier verdict on this finding. It always has
   * `group: { key, applied: true }`, and the decision is in `ReviewSession.groups` with `carried`.
   */
  carried: z
    .object({
      session: z.string().min(1),
      tester: z.string(),
      carriedAt: z.string(),
      fromGroup: z.boolean().optional(),
    })
    .optional(),
});
export type Verdict = z.infer<typeof VerdictSchema>;

/**
 * An earlier verdict on a finding that was not carried forward (#178): the evidence changed since,
 * or the tester re-opened it. Shown for context while the finding is asked again.
 */
export const EarlierVerdictSchema = z.object({
  verdict: z.enum(['confirmed', 'rejected']),
  note: z.string().optional(),
  decidedAt: z.string(),
  /** The session where a person gave the verdict, and who. */
  session: z.string().min(1),
  tester: z.string(),
  /** What changed since (`EVIDENCE_PARTS` in carry.ts, plus `instance`). Empty when re-opened. */
  changed: z.array(z.string()),
  /** True when the verdict was carried and the tester re-opened it. */
  reopened: z.boolean().optional(),
});
export type EarlierVerdict = z.infer<typeof EarlierVerdictSchema>;

/** What carrying verdicts forward did when this session started (#178). */
export const CarryRecordSchema = z.object({
  /** When the verdicts were carried. */
  at: z.string(),
  /** Earlier sessions that gave a carried verdict or an earlier verdict, newest first. */
  sessions: z.array(z.object({ id: z.string(), tester: z.string(), createdAt: z.string() })),
  /** Earlier verdicts that were not carried, keyed by finding id: shown when asked again. */
  earlier: z.record(z.string(), EarlierVerdictSchema),
});
export type CarryRecord = z.infer<typeof CarryRecordSchema>;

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
  /**
   * Set when the decision was carried from an earlier review session (#177): a later session over
   * the same pages found the same problem (same instance key) and applied the earlier answer to
   * its instances that had no verdict, marked `carried.fromGroup`. `session` and `tester` name the
   * session where a person gave the answer; `decidedAt` stays the time they gave it. Instances
   * whose own evidence changed since an earlier verdict are not filled in: they are the
   * decision's spot-checks. The tester can undo it (`reopenCarriedGroup` in carry.ts).
   */
  carried: z
    .object({ session: z.string().min(1), tester: z.string(), carriedAt: z.string() })
    .optional(),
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
  /** Verdicts carried from earlier sessions (#178). Optional: sessions without it still load. */
  carry: CarryRecordSchema.optional(),
  /** Issues the tester logged themselves (engine "human"). */
  manual: z.array(FindingSchema),
  /**
   * Every scanned page's title next to its main heading (2.4.2, #203): from the scan, then
   * replaced by what the live page showed when the reviewer opened it. Optional: sessions from
   * before it still load.
   */
  titles: z.array(PageTitleRowSchema).optional(),
  /**
   * The WCAG-EM page sample this session walks (#183 item 4), from `clear-a11y sample`, with what
   * the tester did at each sampled page. Its pages are the scope, in the sample's order. Optional:
   * sessions without a sample still load.
   */
  sample: ReviewSampleSchema.optional(),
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
  /** An earlier verdict that was not carried (the evidence changed, or it was re-opened). */
  earlier?: EarlierVerdict;
  /**
   * Set on the first image of a page's images-of-text gallery (#210 item 5): every candidate on
   * the page view, asked as one question. The item's `verdict` is set only when every image has
   * one.
   */
  gallery?: PageGallery;
}
