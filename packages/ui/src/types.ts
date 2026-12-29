import type { SearchIndex } from './search/search.js';

/** Same values as core's Tier. Declared here so @clear-a11y/ui depends only on Preact. */
export type Tier = 'violation' | 'likely' | 'needs-review';
export const TIERS: readonly Tier[] = ['violation', 'likely', 'needs-review'];
export const TIER_LABEL: Readonly<Record<Tier, string>> = {
  violation: 'Violation',
  likely: 'Likely',
  'needs-review': 'Needs review',
};

export type GroupBy = 'problem' | 'page' | 'wcag';

/** The slice of a finding the report app needs to group, page and label it. */
export interface AppFinding {
  /** Position in the report (1-based); the server-rendered article is `#finding-<n>`. */
  n: number;
  tier: Tier;
  ruleId: string;
  /** Rule title, or the rule id when no metadata was given. */
  title: string;
  /** How to fix (the finding's own fix, else the rule's). */
  fix?: string;
  /** `file:line` when the finding maps to source. */
  source?: string;
  url: string;
  /** Host + path + query, for display. */
  pageLabel: string;
  state: string;
  viewport: string;
  selector: string;
  wcag: string[];
  /** The finding has a focus path diagram. */
  focusPath: boolean;
  /** The finding shows its reading order next to its on-screen order (1.3.2, #199). */
  readingOrder: boolean;
  /** The finding has a needs-review question. */
  question: boolean;
}

/** The JSON the reporter embeds as `<script type="application/json" id="ca-report-data">`. */
export interface ReportAppData {
  v: 1;
  /** Sorted as the report sorts them, so `findings[n - 1].n === n`. */
  findings: AppFinding[];
  /** WCAG criterion -> "1.4.3 Contrast (Minimum)". */
  sc: Record<string, string>;
  /** Number of page views scanned. */
  pageViews: number;
  /** Number of recorded flow runs (ADR 0035). Absent when no flow ran. */
  flows?: number;
  search: SearchIndex;
}
