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
});
export type Verdict = z.infer<typeof VerdictSchema>;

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
  /** Issues the tester logged themselves (engine "human"). */
  manual: z.array(FindingSchema),
  runs: z.array(ReviewRunSchema),
  /** The item shown last, so a resumed session starts there. */
  cursor: z.string().optional(),
});
export type ReviewSession = z.infer<typeof ReviewSessionSchema>;

/** A queued finding plus the verdict it has so far. */
export interface QueueItem {
  finding: Finding;
  verdict?: Verdict;
}
