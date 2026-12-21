import type { IncompletePageReason, Tier } from '@clear-a11y/core';

export interface Ratio {
  expected: number;
  matched: number;
  recall: number;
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
  pageViewsWithGap: number;
  /** Page views with a gap from a default engine. */
  pageViewsPartial: number;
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
