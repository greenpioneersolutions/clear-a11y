import { compareSc, layerOf, type ExpectedPage, type Finding, type Tier } from '@clear-a11y/core';
import { tallyCriteria, uncitedCriteria, type CriterionTally } from './criteria.js';
import { findingMatchesIssue } from './match.js';
import { createKindTally } from './split-recall.js';
import {
  createIssueTypeTally,
  createTierTally,
  instanceRecall,
  namesInstance,
  questionsPerPage,
  TIERS,
} from './tier-metrics.js';
import type { BenchmarkResult, GroupResult, Ratio } from './types.js';

const ratio = (expected: number, matched: number): Ratio => ({
  expected,
  matched,
  recall: expected === 0 ? 1 : round(matched / expected),
});

export const round = (n: number) => Math.round(n * 1000) / 1000;

function sortKeys<T>(
  obj: Record<string, T>,
  cmp?: (a: string, b: string) => number,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => (cmp ? cmp(a, b) : a.localeCompare(b))),
  );
}

/**
 * Scores findings against human-auditor ground truth.
 * `findingsByPage` is keyed by fixture page path (e.g. "keyboard/trap.html").
 */
export function scoreBenchmark(
  expected: readonly ExpectedPage[],
  findingsByPage: ReadonlyMap<string, readonly Finding[]>,
  options: {
    label?: string;
    now?: Date;
    /** Score each page group on its own too (`byGroup`). Default true. */
    groups?: boolean;
  } = {},
): BenchmarkResult {
  const bySc: CriterionTally = {};
  const byLayer: Record<string, { e: number; m: number }> = {};
  const foundBy: Record<string, number> = {};
  const byTier: Record<Tier, number> = { violation: 0, likely: 0, 'needs-review': 0 };
  const missed: BenchmarkResult['missed'] = [];
  const matched: NonNullable<BenchmarkResult['matched']> = [];
  const falsePositives: BenchmarkResult['falsePositives'] = [];
  const unmatched: NonNullable<BenchmarkResult['unmatchedFindings']> = [];
  const noise: BenchmarkResult['correctPatternNoise'] = [];
  let expectedIssues = 0;
  let matchedIssues = 0;
  let vTotal = 0;
  let vTp = 0;
  let total = 0;
  let outsideScope = 0;
  const noisyPages = new Set<string>();
  const tiers = createTierTally();
  const issueTypes = createIssueTypeTally();
  const kinds = createKindTally();
  const questions: Array<[string, number]> = [];
  let instances = 0;
  let instancesMatched = 0;

  for (const page of expected) {
    const all = findingsByPage.get(page.page) ?? [];
    const findings = inScope(page, all);
    outsideScope += all.length - findings.length;
    total += findings.length;
    if (page.correctPattern && findings.length) noisyPages.add(page.page);
    // Every question on the page, in the source's scope or not: a reviewer answers them all.
    questions.push([page.page, all.filter((f) => f.tier === 'needs-review').length]);

    for (const f of findings) {
      byTier[f.tier]++;
      const matchesSome = page.issues.some((issue) => findingMatchesIssue(f, issue));
      tiers.add(f, matchesSome ? 'matched' : page.correctPattern ? 'correct-pattern' : 'unmatched');
      if (page.correctPattern)
        noise.push({
          page: page.page,
          ruleId: f.ruleId,
          selector: f.target.selector,
          tier: f.tier,
        });
      if (f.tier === 'violation') {
        vTotal++;
        if (matchesSome) vTp++;
        else
          falsePositives.push({
            page: page.page,
            ruleId: f.ruleId,
            selector: f.target.selector,
            tier: f.tier,
            message: f.message,
          });
      } else if (!matchesSome && !page.correctPattern)
        unmatched.push({
          page: page.page,
          ruleId: f.ruleId,
          selector: f.target.selector,
          tier: f.tier,
          wcag: f.wcag,
          state: f.page.state,
          message: f.message,
        });
    }

    for (const issue of page.issues) {
      expectedIssues++;
      byLayer[issue.layer] ??= { e: 0, m: 0 };
      byLayer[issue.layer].e++;
      const hits = findings.filter((f) => findingMatchesIssue(f, issue));
      const uncited = uncitedCriteria(tallyCriteria(bySc, issue.wcag, hits));
      issueTypes.add(page.page, issue, hits.length > 0);
      kinds.add(issue, hits);
      if (namesInstance(issue)) {
        instances++;
        if (hits.length) instancesMatched++;
      }
      if (hits.length) {
        matchedIssues++;
        byLayer[issue.layer].m++;
        for (const layer of new Set(hits.map((h) => layerOf(h.engine))))
          foundBy[layer] = (foundBy[layer] ?? 0) + 1;
        matched.push({
          page: page.page,
          id: issue.id,
          wcag: issue.wcag,
          layer: issue.layer,
          description: issue.description,
          rules: [...new Set(hits.map((h) => h.ruleId))].sort(),
          ...(uncited.length ? { uncited } : {}),
        });
      } else {
        missed.push({
          page: page.page,
          id: issue.id,
          wcag: issue.wcag,
          layer: issue.layer,
          description: issue.description,
        });
      }
    }
  }

  const recallByKind = kinds.summary();
  const byGroup =
    options.groups !== false && expected.some((p) => p.group)
      ? scoreGroups(expected, findingsByPage, options.now)
      : undefined;

  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    ...(options.label ? { label: options.label } : {}),
    pages: expected.length,
    correctPatternPages: expected.filter((p) => p.correctPattern).length,
    expectedIssues,
    matchedIssues,
    recall: expectedIssues === 0 ? 0 : round(matchedIssues / expectedIssues),
    violation: {
      total: vTotal,
      truePositive: vTp,
      falsePositive: vTotal - vTp,
      precision: vTotal === 0 ? null : round(vTp / vTotal),
    },
    findings: { total, byTier },
    precisionByTier: tiers.byTier(),
    precisionBySc: tiers.bySc(),
    questionsPerPage: questionsPerPage(questions),
    instanceRecall: instanceRecall(instances, instancesMatched, expectedIssues - instances),
    issueTypeRecall: issueTypes.summary(),
    ...(Object.keys(recallByKind).length ? { recallByKind } : {}),
    ...(byGroup ? { byGroup } : {}),
    bySc: sortKeys(
      Object.fromEntries(Object.entries(bySc).map(([k, v]) => [k, ratio(v.e, v.m)])),
      compareSc,
    ),
    byLayer: sortKeys(
      Object.fromEntries(Object.entries(byLayer).map(([k, v]) => [k, ratio(v.e, v.m)])),
    ),
    foundBy: sortKeys(foundBy),
    matched,
    missed,
    falsePositives,
    unmatchedFindings: unmatched,
    correctPatternNoise: noise,
    correctPatternPagesWithNoise: noisyPages.size,
    ...(expected.some((p) => p.scope) ? { outsideScope } : {}),
  };
}

/**
 * The findings a page is scored on. A page with a `scope` (external sources) only makes claims
 * about those criteria: findings on other criteria are counted apart, never as false positives or
 * noise.
 */
function inScope(page: ExpectedPage, all: readonly Finding[]): readonly Finding[] {
  const scope = page.scope;
  return scope ? all.filter((f) => f.wcag.some((sc) => scope.includes(sc))) : all;
}

/** The most certain tier among `tiers` (`violation`, then `likely`, then `needs-review`). */
export function strongestTier(tiers: Iterable<Tier>): Tier | undefined {
  const seen = new Set(tiers);
  return TIERS.find((t) => seen.has(t));
}

/**
 * Matched issues by the most certain tier among their matching findings (#187), and the recall
 * left without `needs-review` matches. A matched issue counts once, under its best tier, so the
 * counts add up to the matched issues. Reporting only: on subjective pages ("needs-review
 * expected") a question on the right element is the honest answer, and this shows recall both
 * with and without a person's answers.
 */
export function matchesByTier(
  expected: readonly ExpectedPage[],
  findingsByPage: ReadonlyMap<string, readonly Finding[]>,
): { matchedByTier: Record<Tier, number>; recallWithoutNeedsReview: number } {
  const matchedByTier: Record<Tier, number> = { violation: 0, likely: 0, 'needs-review': 0 };
  let issues = 0;
  for (const page of expected) {
    const findings = inScope(page, findingsByPage.get(page.page) ?? []);
    for (const issue of page.issues) {
      issues++;
      const best = strongestTier(
        findings.filter((f) => findingMatchesIssue(f, issue)).map((f) => f.tier),
      );
      if (best) matchedByTier[best]++;
    }
  }
  const withoutQuestions = matchedByTier.violation + matchedByTier.likely;
  return {
    matchedByTier,
    recallWithoutNeedsReview: issues === 0 ? 1 : round(withoutQuestions / issues),
  };
}

/**
 * Scores each page group on its own (#187): the same scoring as the whole run, on the pages of
 * that group only. Groups are listed A–Z; pages without a group are in none.
 */
function scoreGroups(
  expected: readonly ExpectedPage[],
  findingsByPage: ReadonlyMap<string, readonly Finding[]>,
  now: Date | undefined,
): Record<string, GroupResult> {
  const groups = [...new Set(expected.flatMap((p) => (p.group ? [p.group] : [])))].sort();
  return Object.fromEntries(
    groups.map((group) => {
      const pages = expected.filter((p) => p.group === group);
      const r = scoreBenchmark(pages, findingsByPage, { now, groups: false });
      const result: GroupResult = {
        pages: r.pages,
        correctPatternPages: r.correctPatternPages,
        expectedIssues: r.expectedIssues,
        matchedIssues: r.matchedIssues,
        recall: r.recall,
        violation: r.violation,
        precisionByTier: r.precisionByTier as GroupResult['precisionByTier'],
        correctPatternNoise: r.correctPatternNoise.length,
        correctPatternPagesWithNoise: r.correctPatternPagesWithNoise ?? 0,
        ...matchesByTier(pages, findingsByPage),
        bySc: r.bySc,
      };
      return [group, result];
    }),
  );
}
