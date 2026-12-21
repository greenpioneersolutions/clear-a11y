import type { Finding } from '@clear-a11y/core';
import type { TicketInput } from './input.js';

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
  /**
   * Issues the tester logged in the session (engine `human`, rule `human/manual`), with the
   * evidence captured when they were logged. Filed with the input's findings (`withLoggedIssues`)
   * and deduplicated by tracking key like them. Give them only when the session reviewed the
   * input's scan: they were seen on that scan's pages, and nothing retests them.
   */
  logged?: readonly Finding[];
}

/** The reviewer's verdict on a finding, if any. */
export function verdictOf(review: TicketReview | undefined, f: Finding): TicketVerdict | undefined {
  return review && Object.hasOwn(review.verdicts, f.id) ? review.verdicts[f.id] : undefined;
}

export const isRejected = (review: TicketReview | undefined, f: Finding) =>
  verdictOf(review, f)?.verdict === 'rejected';

export const isConfirmed = (review: TicketReview | undefined, f: Finding) =>
  verdictOf(review, f)?.verdict === 'confirmed';

/** True for an issue the tester logged in the review session (`TicketReview.logged`). */
export function isLogged(review: TicketReview | undefined, f: Finding): boolean {
  return !!review?.logged?.some((l) => l.id === f.id);
}

/**
 * The input with the review session's logged issues added to the findings that may get a ticket,
 * and to the findings still present (so `--close-resolved` never closes their tickets). A logged
 * issue already in the input (same id) is not added twice. Pure: the input is not changed.
 */
export function withLoggedIssues(
  input: TicketInput,
  review: TicketReview | undefined,
): TicketInput {
  const ids = new Set(input.findings.map((f) => f.id));
  const added = (review?.logged ?? []).filter((f) => {
    if (ids.has(f.id)) return false;
    ids.add(f.id);
    return true;
  });
  if (!added.length) return input;
  const current = new Set(input.current.map((f) => f.id));
  return {
    ...input,
    findings: [...input.findings, ...added],
    current: [...input.current, ...added.filter((f) => !current.has(f.id))],
  };
}

/** What a review session changed in an export, for the plan. */
export interface ReviewEffect {
  session: string;
  /** Findings of the input a reviewer marked not a problem: not filed. */
  rejected: number;
  /** Filed findings a reviewer confirmed: their tickets say so. */
  confirmed: number;
  /**
   * Issues the tester logged in the session that are in the tickets (new or already filed). Left
   * out when there are none.
   */
  logged?: number;
}
