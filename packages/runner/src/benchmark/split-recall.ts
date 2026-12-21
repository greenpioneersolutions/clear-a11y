import { compareSc, RECALL_KINDS, type ExpectedIssue } from '@clear-a11y/core';
import type { CitesCriteria } from './criteria.js';
import type { Ratio } from './types.js';

/**
 * Split recall (#204, #208): recall of one criterion by the `kind` its expected issues are tagged
 * with, for example 4.1.3 by the action that shows the message, or 1.3.5 by what is wrong with
 * the token. Reporting only; the decision is docs/decisions/2026-12-21-bench-split-recall.md.
 */

/** The kind an untagged issue counts as. */
export const OTHER_KIND = 'other';

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The label of a kind of a criterion, from `RECALL_KINDS`; the kind itself when it has none. */
export function kindLabel(sc: string, kind: string): string {
  if (kind === OTHER_KIND) return 'Other (no kind given)';
  const labels = (RECALL_KINDS as Record<string, Record<string, string>>)[sc];
  return labels?.[kind] ?? kind;
}

/** The kinds of a criterion in report order: `RECALL_KINDS` order, then any others A–Z, "other" last. */
function kindOrder(sc: string, kinds: Iterable<string>): string[] {
  const known = Object.keys((RECALL_KINDS as Record<string, Record<string, string>>)[sc] ?? {});
  const rank = (k: string) =>
    k === OTHER_KIND
      ? Number.MAX_SAFE_INTEGER
      : known.indexOf(k) < 0
        ? known.length
        : known.indexOf(k);
  return [...kinds].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * Counts expected issues by their primary (first) criterion and their `kind`. An issue counts as
 * matched when a finding that matches it cites that criterion, the same rule as recall by criterion
 * (`criteria.ts`). Only criteria with at least one tagged issue are reported, and their untagged
 * issues count as "other", so a run with no tags has no split.
 */
export function createKindTally() {
  const bySc = new Map<string, Map<string, { e: number; m: number }>>();
  const tagged = new Set<string>();
  return {
    add(issue: Pick<ExpectedIssue, 'wcag' | 'kind'>, hits: readonly CitesCriteria[]): void {
      const sc = issue.wcag[0];
      if (!sc) return;
      const kind = issue.kind ?? OTHER_KIND;
      if (issue.kind) tagged.add(sc);
      const row = bySc.get(sc) ?? new Map<string, { e: number; m: number }>();
      const cell = row.get(kind) ?? { e: 0, m: 0 };
      cell.e++;
      if (hits.some((h) => h.wcag.includes(sc))) cell.m++;
      row.set(kind, cell);
      bySc.set(sc, row);
    },
    /** Recall per criterion and kind; empty when no issue has a kind. */
    summary(): Record<string, Record<string, Ratio>> {
      return Object.fromEntries(
        [...tagged].sort(compareSc).map((sc) => {
          const row = bySc.get(sc) as Map<string, { e: number; m: number }>;
          return [
            sc,
            Object.fromEntries(
              kindOrder(sc, row.keys()).map((kind) => {
                const { e, m } = row.get(kind) as { e: number; m: number };
                return [kind, { expected: e, matched: m, recall: e === 0 ? 0 : round(m / e) }];
              }),
            ),
          ];
        }),
      );
    },
  };
}
