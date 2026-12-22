import type { IncompletePageReason, Tier } from '@clear-a11y/core';

export interface Ratio {
  expected: number;
  matched: number;
  recall: number;
}

/**
 * Precision of one tier: findings that match an expected issue / all findings of the tier.
 * `unmatched` are findings on barrier pages that match no expected issue; `onCorrectPatternPages`
 * are findings on correct-pattern pages. Both count against precision. For `likely` and
 * `needs-review` it is a lower bound: an unmatched finding may be a real barrier that has no
 * expected entry yet. Reporting only; no threshold gates CI (#187).
 */
export interface TierPrecision {
  total: number;
  matched: number;
  unmatched: number;
  onCorrectPatternPages: number;
  /** null when the run has no findings of this tier. */
  precision: number | null;
}

/** Findings of one tier citing one criterion, and how many of them match an expected issue. */
export interface TierCount {
  total: number;
  matched: number;
  precision: number | null;
}

/** Review questions (`needs-review` findings) per scanned page. Reporting only. */
export interface QuestionsPerPage {
  /** Scanned pages, correct-pattern pages included. */
  pages: number;
  pagesWithQuestions: number;
  questions: number;
  mean: number;
  max: number;
  /** The first page, in page order, with `max` questions; null when no page has any. */
  maxPage: string | null;
}

/**
 * Recall over expected issues that name the failing element (selector other than `*`): each is
 * one failing instance. `pageLevel` counts the issues left out. `recall` is null when no issue
 * names an element.
 */
export interface InstanceRecall {
  expected: number;
  matched: number;
  recall: number | null;
  pageLevel: number;
}

/**
 * One group of pages scored on its own (#187), for example the W3C ACT examples whose rule needs
 * human judgment ("subjective") and those a tool can decide ("objective"). Counted exactly like
 * the whole run, on the group's pages only.
 */
export interface GroupResult {
  pages: number;
  correctPatternPages: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: BenchmarkResult['violation'];
  precisionByTier: Record<Tier, TierPrecision>;
  /** Findings of any tier on the group's correct-pattern pages. */
  correctPatternNoise: number;
  correctPatternPagesWithNoise: number;
  /**
   * Matched issues by the most certain tier among their matching findings (#187): each matched
   * issue counts once, so these add up to `matchedIssues`. Absent in results recorded before it
   * existed.
   */
  matchedByTier?: Record<Tier, number>;
  /**
   * Recall counting only issues matched by a `violation` or `likely` finding: the recall left
   * without a person's answers to `needs-review` questions. Absent in older results.
   */
  recallWithoutNeedsReview?: number;
  bySc: Record<string, Ratio>;
}

/** A page view that reported a gap: the page's short name (fixture path or `source/page`), state and viewport. */
export interface BenchmarkGapView {
  page: string;
  state: string;
  viewport: string;
}

/**
 * One kind of gap and how many page views reported it. `ruleId` is absent for engine-wide gaps.
 * `views` names those page views (`views.length === pageViews`); results recorded before #91 lack it.
 */
export interface BenchmarkGapEntry {
  engine: string;
  reason: IncompletePageReason;
  ruleId?: string;
  pageViews: number;
  views?: BenchmarkGapView[];
}

/** Gaps the scans of a benchmark run reported (ADR 0026). Counting only: scoring ignores it. */
export interface BenchmarkGaps {
  scans: number;
  /** Scans with a gap from a default engine (these make a run `partial`). */
  scansPartial: number;
  pageViews: number;
  /** Page views with a gap from any engine (`too-little-text` entries are not gaps). */
  pageViewsWithGap: number;
  /** Page views with a gap from a default engine. */
  pageViewsPartial: number;
  /**
   * The page views of `pageViewsPartial` by the reason of their default-engine gaps: a page view
   * with gaps of two reasons counts under both. Absent in results recorded before it existed.
   */
  partialByReason?: Partial<Record<IncompletePageReason, number>>;
  /**
   * The page views of `pageViewsPartial` by the default engine that reported the gap: a page view
   * with gaps from two engines counts under both. Absent in results recorded before it existed.
   */
  partialByEngine?: Record<string, number>;
  /**
   * The page views of `pageViewsPartial` whose default-engine gaps all name a rule: only some rules
   * went unchecked there, every other check of every engine finished. The rest left a whole
   * engine's checks unchecked. Absent in results recorded before it existed.
   */
  pageViewsPartialRuleOnly?: number;
  /**
   * Page views where a rule had too little text to judge (`too-little-text` entries, ADR 0026
   * Amendment 1). Not gaps: they are not in `pageViewsWithGap`, `pageViewsPartial` or `entries`.
   * Absent in results recorded before it existed.
   */
  pageViewsTooLittleText?: number;
  /**
   * The page views of `pageViewsTooLittleText` by rule id (the engine for an entry without one): a
   * page view with two such rules counts under both. Absent in results recorded before it existed.
   */
  tooLittleTextByRule?: Record<string, number>;
  /** One row per (engine, reason, rule id), most page views first. */
  entries: BenchmarkGapEntry[];
}

export interface BenchmarkResult {
  generatedAt: string;
  label?: string;
  pages: number;
  correctPatternPages: number;
  expectedIssues: number;
  matchedIssues: number;
  /** Matched expected issues / expected issues, any tier. */
  recall: number;
  violation: {
    total: number;
    truePositive: number;
    falsePositive: number;
    /** null when there are no violation findings at all. */
    precision: number | null;
  };
  findings: { total: number; byTier: Record<Tier, number> };
  /**
   * Precision of every tier (`violation` repeats `violation.precision`). Reporting only, no
   * threshold. Absent in results recorded before it existed.
   */
  precisionByTier?: Record<Tier, TierPrecision>;
  /**
   * Precision of each tier by WCAG success criterion: a finding counts under every criterion it
   * cites, as matched when it matches any expected issue. Tiers with no findings for a criterion
   * are omitted. Absent in results recorded before it existed.
   */
  precisionBySc?: Record<string, Partial<Record<Tier, TierCount>>>;
  /** `needs-review` findings per scanned page. Absent in results recorded before it existed. */
  questionsPerPage?: QuestionsPerPage;
  /** Recall per failing element, where the expected entries name one. Absent in older results. */
  instanceRecall?: InstanceRecall;
  /**
   * Recall per issue type: a page and an issue's primary criterion, found when any of its issues
   * was matched. Absent in results recorded before it existed.
   */
  issueTypeRecall?: Ratio;
  /**
   * Recall of a criterion split by the `kind` its expected issues are tagged with (#204, #208):
   * criterion -> kind -> recall. An issue counts under its primary criterion only, and untagged
   * issues of a criterion that has tagged ones count as "other". Only criteria with a tagged issue
   * are listed. Absent in results recorded before it existed.
   */
  recallByKind?: Record<string, Record<string, Ratio>>;
  /**
   * The run scored again on each page group (`group` in the expected files, #187), keyed by group.
   * Pages without a group are in none. Present only when some page has a group.
   */
  byGroup?: Record<string, GroupResult>;
  /**
   * Recall per WCAG success criterion. An issue counts under every criterion it lists, and as
   * matched under a criterion only when a matching finding cites it (see `criteria.ts`), so these
   * rows can add up to more than `expectedIssues`. Results recorded before #187 counted only the
   * issue's first criterion.
   */
  bySc: Record<string, Ratio>;
  /** Recall keyed by the layer we expect to catch the issue. */
  byLayer: Record<string, Ratio>;
  /** For matched issues: which layers actually found them (an issue can count for several). */
  foundBy: Record<string, number>;
  /**
   * Matched expected issues, page by page, with the rules whose findings matched them and the
   * criteria they list that no matching finding cites (`uncited`, omitted when empty). Absent in
   * results recorded before it existed.
   */
  matched?: Array<{
    page: string;
    id: string;
    wcag: string[];
    layer: string;
    description: string;
    rules: string[];
    uncited?: string[];
  }>;
  missed: Array<{ page: string; id: string; wcag: string[]; layer: string; description: string }>;
  falsePositives: Array<{
    page: string;
    ruleId: string;
    selector: string;
    tier: Tier;
    message: string;
  }>;
  /**
   * `likely` and `needs-review` findings on pages with seeded barriers that match no expected issue,
   * page by page in page order, with the state they were found in. Unmatched `violation` findings
   * are `falsePositives`, and findings on correct-pattern pages are `correctPatternNoise`. They are
   * not scored: the list shows a refresh what a rule reports beyond the expected entries, to decide
   * whether a page needs one. Absent in results recorded before it existed.
   */
  unmatchedFindings?: Array<{
    page: string;
    ruleId: string;
    selector: string;
    tier: Exclude<Tier, 'violation'>;
    wcag: string[];
    state: string;
    message: string;
  }>;
  /** Findings of any tier on correct-pattern pages (noise that erodes trust). */
  correctPatternNoise: Array<{ page: string; ruleId: string; selector: string; tier: Tier }>;
  /** Correct-pattern pages with at least one finding (absent in results recorded before it existed). */
  correctPatternPagesWithNoise?: number;
  /**
   * Findings on pages with a `scope` (external sources) that share no criterion with it: the source
   * makes no claim about them, so they are neither false positives nor noise. Present only when
   * some page has a scope.
   */
  outsideScope?: number;
  /** Gaps the scans reported (absent in results recorded before it existed). */
  gaps?: BenchmarkGaps;
}
