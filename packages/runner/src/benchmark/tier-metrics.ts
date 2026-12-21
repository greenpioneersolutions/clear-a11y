import { compareSc, type ExpectedIssue, type Tier } from '@clear-a11y/core';
import type { InstanceRecall, QuestionsPerPage, Ratio, TierCount, TierPrecision } from './types.js';

/**
 * Reporting-only metrics beside `violation` precision (#187, #188 lead 2, #192, #196, #204):
 * precision of every tier, precision by criterion, review questions per page, instance recall and
 * recall by issue type. Nothing here gates CI; the decision is
 * docs/decisions/2026-12-20-bench-tier-precision.md.
 */

export const TIERS: readonly Tier[] = ['violation', 'likely', 'needs-review'];

const round = (n: number) => Math.round(n * 1000) / 1000;
const precisionOf = (matched: number, total: number) =>
  total === 0 ? null : round(matched / total);

/** Where a scored finding stands against the expected issues. */
export type FindingOutcome = 'matched' | 'unmatched' | 'correct-pattern';

/**
 * Counts findings per tier and per (criterion, tier). A finding is `matched` when it matches an
 * expected issue, `unmatched` when it is on a barrier page and matches none, and `correct-pattern`
 * when it is on a correct-pattern page. Precision = matched / all, so findings on correct-pattern
 * pages count against it, as they do for `violation`.
 */
export function createTierTally() {
  const byTier = Object.fromEntries(
    TIERS.map((t) => [t, { total: 0, matched: 0, unmatched: 0, onCorrectPatternPages: 0 }]),
  ) as Record<Tier, Omit<TierPrecision, 'precision'>>;
  const bySc = new Map<string, Partial<Record<Tier, { total: number; matched: number }>>>();

  return {
    add(finding: { tier: Tier; wcag: readonly string[] }, outcome: FindingOutcome): void {
      const t = byTier[finding.tier];
      t.total++;
      if (outcome === 'matched') t.matched++;
      else if (outcome === 'unmatched') t.unmatched++;
      else t.onCorrectPatternPages++;
      // Counted under every criterion the finding cites, once each.
      for (const sc of new Set(finding.wcag)) {
        const row = bySc.get(sc) ?? {};
        const cell = (row[finding.tier] ??= { total: 0, matched: 0 });
        cell.total++;
        if (outcome === 'matched') cell.matched++;
        bySc.set(sc, row);
      }
    },
    byTier(): Record<Tier, TierPrecision> {
      return Object.fromEntries(
        TIERS.map((tier) => {
          const t = byTier[tier];
          return [tier, { ...t, precision: precisionOf(t.matched, t.total) }];
        }),
      ) as Record<Tier, TierPrecision>;
    },
    bySc(): Record<string, Partial<Record<Tier, TierCount>>> {
      return Object.fromEntries(
        [...bySc.entries()]
          .sort(([a], [b]) => compareSc(a, b))
          .map(([sc, row]) => [
            sc,
            Object.fromEntries(
              TIERS.filter((tier) => row[tier]).map((tier) => {
                const c = row[tier] as { total: number; matched: number };
                return [tier, { ...c, precision: precisionOf(c.matched, c.total) }];
              }),
            ),
          ]),
      );
    },
  };
}

/**
 * Review questions per scanned page: the mean and the most on one page (the first such page in
 * page order). `counts` is the number of `needs-review` findings on each page, in page order.
 */
export function questionsPerPage(
  counts: ReadonlyArray<[page: string, n: number]>,
): QuestionsPerPage {
  let questions = 0;
  let max = 0;
  let maxPage: string | null = null;
  let pagesWithQuestions = 0;
  for (const [page, n] of counts) {
    questions += n;
    if (n > 0) pagesWithQuestions++;
    if (n > max) {
      max = n;
      maxPage = page;
    }
  }
  return {
    pages: counts.length,
    pagesWithQuestions,
    questions,
    mean: counts.length === 0 ? 0 : round(questions / counts.length),
    max,
    maxPage,
  };
}

/**
 * True when an expected issue names the failing element itself: its selector is not `*` and none
 * of its alternatives is. Issues with `*` are page-level (the external sources mostly report one
 * barrier per page or per criterion) and are left out of instance recall.
 */
export function namesInstance(issue: Pick<ExpectedIssue, 'selector'>): boolean {
  return !issue.selector.split(' | ').some((alt) => alt.trim() === '*');
}

/** Instance recall from the counts of instance-level issues; `recall` is null when there are none. */
export function instanceRecall(
  expected: number,
  matched: number,
  pageLevel: number,
): InstanceRecall {
  return { expected, matched, recall: precisionOf(matched, expected), pageLevel };
}

/**
 * Recall by issue type: an issue type is a page and an issue's first (primary) criterion. A type
 * counts as found when any of its issues was matched, so a page with five low-contrast elements
 * found once is one found type but one of five instances.
 */
export function createIssueTypeTally() {
  const types = new Map<string, boolean>();
  return {
    add(page: string, issue: Pick<ExpectedIssue, 'wcag'>, matched: boolean): void {
      const key = `${page}\u0000${issue.wcag[0] ?? ''}`;
      types.set(key, (types.get(key) ?? false) || matched);
    },
    summary(): Ratio {
      const expected = types.size;
      const matched = [...types.values()].filter(Boolean).length;
      return { expected, matched, recall: expected === 0 ? 0 : round(matched / expected) };
    },
  };
}
