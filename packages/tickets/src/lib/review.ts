import type { Finding } from '@clear-a11y/core';

/**
 * Verdicts from a guided-review session (#177), as ticket export uses them. This package doesn't
 * read sessions itself: the caller (the CLI) reads one with `@clear-a11y/review`
 * (`decidedVerdicts`), whose result has this shape. A verdict never changes a finding's tier
 * (ADR 0019); it only decides whether the finding is filed and what the ticket says.
 */
export interface TicketVerdict {
  /** `confirmed`: a reviewer agreed it is a real barrier. `rejected`: not a problem. */
  verdict: 'confirmed' | 'rejected';
  /** ISO time of the decision. */
  decidedAt: string;
  /**
   * Set when one group decision covered this finding and every other instance of the same problem:
   * `instances` counts them all, `spotChecks` the ones the reviewer opened to check it.
   */
  group?: { instances: number; spotChecks: number };
}

export interface TicketReview {
  /** The review session id, named in ticket bodies and close comments. */
  session: string;
  /** Verdicts keyed by finding id. Skipped and undecided findings have none. */
  verdicts: Readonly<Record<string, TicketVerdict>>;
}

/** The reviewer's verdict on a finding, if any. */
export function verdictOf(review: TicketReview | undefined, f: Finding): TicketVerdict | undefined {
  return review && Object.hasOwn(review.verdicts, f.id) ? review.verdicts[f.id] : undefined;
}

export const isRejected = (review: TicketReview | undefined, f: Finding) =>
  verdictOf(review, f)?.verdict === 'rejected';

export const isConfirmed = (review: TicketReview | undefined, f: Finding) =>
  verdictOf(review, f)?.verdict === 'confirmed';

/** What a review session changed in an export, for the plan. */
export interface ReviewEffect {
  session: string;
  /** Findings of the input a reviewer marked not a problem: not filed. */
  rejected: number;
  /** Filed findings a reviewer confirmed: their tickets say so. */
  confirmed: number;
}
