import type { Tier } from '@clear-a11y/core';

/**
 * Where a rule comes from:
 * - `engine`: a Clear A11Y browser engine rule with its own page in docs/rules/.
 * - `ai`: an AI judge (off by default; never `violation`).
 * - `axe`: an axe-core rule run by the static layer (`static/<axe id>`).
 * - `lint`: a source lint rule run by the repo layer (`repo/<plugin>/<rule>`).
 */
export type RuleSource = 'engine' | 'ai' | 'axe' | 'lint';

/** A link to read more. Never quoted: knowledge answers link to W3C and third-party prose. */
export interface Link {
  label: string;
  url: string;
}

export interface CodeExample {
  /** Fence language ("html", "css", "tsx"...), or "" when the doc didn't name one. */
  lang: string;
  code: string;
}

export interface FixtureLink {
  /** Repo-relative path, e.g. "fixtures/site/keyboard/focus-not-visible-ok.html". */
  path: string;
  /** Where to read it online. */
  url: string;
  /** `barrier`: the seeded problem. `ok`: the correct pattern, which produces no findings. */
  kind: 'barrier' | 'ok' | 'other';
  /**
   * The file's source, for small correct-pattern files of sample repos (repo lint rules), so the
   * pattern ships with the package. Absent for pages: open `url`.
   */
  code?: string;
}

/** Sections of a rule's doc page, as Markdown (links made absolute). Missing when the doc has none. */
export interface RuleSections {
  whatItCatches?: string;
  whoItAffects?: string;
  /** "WCAG and tier" / "Tier": when the rule reports each tier. */
  tiers?: string;
  howToFix?: string;
  /** "How it's detected" / "How it's measured". */
  howDetected?: string;
  limitations?: string;
  /** "Correct pattern": code that the rule's correct-pattern fixture contains (axe rule pages). */
  correctPattern?: string;
  /** "Retest": how to check the fix (axe rule pages). */
  retest?: string;
  /** "Further reading": links to the axe rule, the W3C Understanding doc and related rules. */
  furtherReading?: string;
}

export interface RuleEntry {
  id: string;
  source: RuleSource;
  /** Producing engine, e.g. "engine-keyboard", "ai-alt-text", "repo-eslint". */
  engine: string;
  /** Benchmark layer: static, keyboard, states, visual, at, widgets, ai, persona or repo. */
  layer: string;
  /**
   * Engine key for `--engines` / `scan_url { engines }`, e.g. "keyboard". Null for repo lint
   * rules (re-run with a repo scan instead).
   */
  engineKey: string | null;
  title: string;
  /** What it catches and who it affects (from the rule metadata). */
  description: string;
  wcag: string[];
  /** Default tier. See `tierNote` and `sections.tiers` when a rule can report several. */
  tier: Tier;
  tierNote?: string;
  /** Short suggested fix (from the rule metadata). */
  fix: string;
  /** Yes/no question for rules that report `needs-review`, when there is a fixed one. */
  question?: string;
  /**
   * The doc page: the rule's own page (`shared: false`), or the shared overview of its family. An
   * axe rule has its own page when we wrote one (`docs/rules/static/<axe-id>.md`).
   */
  doc: { path: string; url: string; shared: boolean };
  sections: RuleSections;
  /** Code blocks from the "How to fix" section, then the "Correct pattern" section. */
  codeExamples: CodeExample[];
  fixtures: FixtureLink[];
  /** Further reading: the axe or lint rule's own docs, the APG pattern, ADRs. */
  links: Link[];
}

/** Overview of a rule family that shares one doc page (axe, repo lint, AI judges). */
export interface FamilyEntry {
  id: 'static' | 'repo' | 'ai';
  title: string;
  doc: { path: string; url: string };
  /** First paragraphs of the overview page (Markdown). */
  summary: string;
}

export interface PatternCheck {
  keys: string[];
  expect: string;
}

/**
 * What one relationship attribute of a widget's parts must point at, as
 * widgets/widget-relationships checks it (generated from the engine's RELATIONSHIP_REQUIREMENTS).
 */
export interface PatternRelationship {
  /** The attributes involved, the one that points first ("aria-controls"). */
  attributes: string[];
  /** The element that carries them, in words ('role="tab"'). */
  on: string;
  /** Roles the attribute must point at; empty when the rule is about where, not which role. */
  pointsAt: string[];
  /** What it must point at, in Clear A11Y's own words. */
  expect: string;
  /** Tier of the finding when the markup proves the relationship wrong. */
  tier: 'violation' | 'likely';
  /** The problem kind the rule reports (`evidence.data.kind`). */
  kind: string;
  /** Minimal markup with the relationship right. */
  example: string;
}

/** A widget keyboard contract, generated from @clear-a11y/engine-widgets. */
export interface PatternEntry {
  kind: string;
  title: string;
  roles: string[];
  apg: string;
  ruleIds: string[];
  /** WCAG success criteria of those rules. */
  wcag: string[];
  checks: PatternCheck[];
  /** What each relationship attribute must point at (empty when the parts point at nothing). */
  relationships: PatternRelationship[];
}

export interface ScCoverage {
  expected: number;
  matched: number;
  recall: number;
}

/** Benchmark numbers from bench-results/latest.json at build time. */
export interface CoverageSnapshot {
  label: string;
  generatedAt: string;
  /** Seeded-barrier fixture pages scanned. */
  pages: number;
  recall: number;
  violationPrecision: number;
  /** Website fixtures, by WCAG success criterion. */
  bySc: Record<string, ScCoverage>;
  /** Repo fixtures (source lint and Storybook), by WCAG success criterion. */
  repoBySc: Record<string, ScCoverage>;
}

export interface KnowledgeIndex {
  schemaVersion: 1;
  /** Base URL of the documentation site (rule pages live under reference/rules/). */
  docsUrl: string;
  /** Base URL for repo files (fixtures, docs) online. */
  repoUrl: string;
  axeVersion: string;
  rules: RuleEntry[];
  families: FamilyEntry[];
  patterns: PatternEntry[];
  coverage: CoverageSnapshot;
}
