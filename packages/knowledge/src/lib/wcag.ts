import { compareSc, WCAG, type SuccessCriterion } from '@clear-a11y/core';
import { KNOWLEDGE } from './data.js';
import { NOT_CONFORMANCE } from './sc.js';
import type { KnowledgeIndex, RuleSource, ScCoverage } from './types.js';

export interface WcagRuleRef {
  id: string;
  title: string;
  tier: string;
  source: RuleSource;
  engine: string;
}

export interface WcagCoverage {
  /** At least one Clear A11Y rule tests this criterion automatically. */
  automated: boolean;
  /** Rules per source (engine, ai, axe, lint). */
  rules: Record<RuleSource, number>;
  /**
   * Seeded-barrier benchmark results for this criterion (bench-results/latest.json at build time).
   * They measure Clear A11Y's rules on its own fixtures, not your site.
   */
  benchmark: {
    label: string;
    generatedAt: string;
    web?: ScCoverage;
    repo?: ScCoverage;
  } | null;
  /** One plain sentence about coverage. */
  summary: string;
}

export interface WcagMatch {
  sc: string;
  title: string;
  level: SuccessCriterion['level'];
  principle: SuccessCriterion['principle'];
  /** WCAG version that introduced it. */
  since: SuccessCriterion['since'];
  /** True for 4.1.1 Parsing (obsolete in WCAG 2.2). */
  removed?: boolean;
  /** The W3C Understanding document: read it for what the criterion requires. */
  understanding: string;
  rules: WcagRuleRef[];
  coverage: WcagCoverage;
}

export interface WcagLookup {
  query: string;
  matches: WcagMatch[];
  /** Matches beyond the limit. */
  more: number;
  note: string;
}

const SC_PATTERN = /^\d\.\d{1,2}\.\d{1,2}$/;
const PREFIX_PATTERN = /^\d(\.\d{1,2})?\.?$/;

const pct = (n: number) => `${Math.round(n * 100)}%`;

function coverageOf(sc: string, rules: WcagRuleRef[], index: KnowledgeIndex): WcagCoverage {
  const counts: Record<RuleSource, number> = { engine: 0, ai: 0, axe: 0, lint: 0 };
  for (const r of rules) counts[r.source]++;
  const web = index.coverage.bySc[sc];
  const repo = index.coverage.repoBySc[sc];
  const automated = rules.length > 0;
  const deterministic = counts.engine + counts.axe + counts.lint;
  const parts: string[] = [];
  if (!automated)
    parts.push(
      'No Clear A11Y rule tests this criterion automatically: check it by hand, using the W3C Understanding document for what it requires.',
    );
  else {
    parts.push(
      `${rules.length} Clear A11Y rule${rules.length === 1 ? '' : 's'} test${rules.length === 1 ? 's' : ''} part of this criterion${deterministic === 0 ? ' (AI judges only, off by default)' : ''}.`,
    );
    if (web)
      parts.push(
        `On Clear A11Y's seeded fixture pages they found ${web.matched} of ${web.expected} planted barrier${web.expected === 1 ? '' : 's'} (${pct(web.recall)}).`,
      );
    if (repo)
      parts.push(
        `On the fixture repos: ${repo.matched} of ${repo.expected} (${pct(repo.recall)}).`,
      );
    if (!web && !repo) parts.push('The benchmark has no seeded barrier for it yet.');
    parts.push(
      'Automated checks cover only part of a criterion; a person still has to check the rest.',
    );
  }
  return {
    automated,
    rules: counts,
    benchmark:
      web || repo
        ? {
            label: index.coverage.label,
            generatedAt: index.coverage.generatedAt,
            ...(web ? { web } : {}),
            ...(repo ? { repo } : {}),
          }
        : null,
    summary: parts.join(' '),
  };
}

function matchOf(c: SuccessCriterion, index: KnowledgeIndex): WcagMatch {
  const rules = index.rules
    .filter((r) => r.wcag.includes(c.sc))
    .map((r) => ({ id: r.id, title: r.title, tier: r.tier, source: r.source, engine: r.engine }));
  return {
    sc: c.sc,
    title: c.title,
    level: c.level,
    principle: c.principle,
    since: c.since,
    ...(c.removed ? { removed: true } : {}),
    understanding: c.understanding,
    rules,
    coverage: coverageOf(c.sc, rules, index),
  };
}

/** Success criteria matching a query: "2.4.7", a prefix ("2.4"), or words of the title ("focus visible"). */
export function findCriteria(query: string): SuccessCriterion[] {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/^(wcag|sc)\s*/, '');
  const all = Object.values(WCAG).sort((a, b) => compareSc(a.sc, b.sc));
  if (SC_PATTERN.test(q)) return all.filter((c) => c.sc === q);
  if (PREFIX_PATTERN.test(q)) {
    const prefix = q.replace(/\.$/, '');
    return all.filter((c) => c.sc.startsWith(`${prefix}.`));
  }
  const words = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  return all.filter((c) => {
    const hay = `${c.title} ${c.principle} level ${c.level}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Looks up WCAG 2.2 success criteria and the Clear A11Y rules (and coverage) for each. */
export function lookupWcag(
  query: string,
  options: { limit?: number } = {},
  index: KnowledgeIndex = KNOWLEDGE,
): WcagLookup {
  const found = findCriteria(query);
  const limit = options.limit ?? 10;
  return {
    query,
    matches: found.slice(0, limit).map((c) => matchOf(c, index)),
    more: Math.max(0, found.length - limit),
    note: NOT_CONFORMANCE,
  };
}
