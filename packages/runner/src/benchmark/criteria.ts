/**
 * Per-criterion credit for benchmark scoring (#187).
 *
 * The rule, shared by every scorer (seeded, external, native, PDF, repo, audit import):
 *
 * - An expected issue counts once in the totals (expected issues, matched issues, recall, by layer),
 *   however many success criteria it lists. A finding matches it when it shares any of them.
 * - In the per-criterion table, the issue counts as expected under **every** criterion it lists.
 * - It counts as matched under a criterion only when a finding that matches the issue **cites that
 *   criterion**. A 1.4.13 finding on an issue listed as 2.1.1 and 1.4.13 earns 1.4.13, not 2.1.1.
 *
 * So the per-criterion rows can add up to more than the totals: they answer "of the issues that
 * involve this criterion, how many did we report under it?", not "how many issues in all?".
 * Decision: docs/decisions/2026-12-19-recall-by-criterion-counts-every-listed-criterion.md
 */

/** One-sentence statement of the rule, for reports. */
export const PER_CRITERION_NOTE =
  'An issue counts under every success criterion it lists, and as matched under a criterion only when a matching finding cites that criterion. Overall recall counts each issue once, so these rows can add up to more than the totals.';

/** Anything that carries criteria: a finding, or a summary of one. */
export interface CitesCriteria {
  readonly wcag: readonly string[];
}

export interface CriterionCredit {
  sc: string;
  /** A finding that matches the issue cites this criterion. */
  matched: boolean;
}

/**
 * Credit for each criterion an expected issue lists, in the issue's order, without duplicates.
 * `hits` are the findings that match the issue (empty when it was missed).
 */
export function criterionCredits(
  issueWcag: readonly string[],
  hits: readonly CitesCriteria[],
): CriterionCredit[] {
  return [...new Set(issueWcag)].map((sc) => ({
    sc,
    matched: hits.some((h) => h.wcag.includes(sc)),
  }));
}

/** Expected / matched counts per criterion, filled by `tallyCriteria`. */
export type CriterionTally = Record<string, { e: number; m: number }>;

/** Adds one expected issue to `acc` under every criterion it lists. Returns the credits. */
export function tallyCriteria(
  acc: CriterionTally,
  issueWcag: readonly string[],
  hits: readonly CitesCriteria[],
): CriterionCredit[] {
  const credits = criterionCredits(issueWcag, hits);
  for (const { sc, matched } of credits) {
    acc[sc] ??= { e: 0, m: 0 };
    acc[sc].e++;
    if (matched) acc[sc].m++;
  }
  return credits;
}

/** Criteria the issue lists that no matching finding cites (all of them when it was missed). */
export const uncitedCriteria = (credits: readonly CriterionCredit[]): string[] =>
  credits.filter((c) => !c.matched).map((c) => c.sc);
