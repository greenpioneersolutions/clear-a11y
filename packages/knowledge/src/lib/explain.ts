import type { Tier } from '@clear-a11y/core';
import { KNOWLEDGE } from './data.js';
import { findRule } from './rules.js';
import { NOT_CONFORMANCE, scLabel, scRefs, type ScRef } from './sc.js';
import type {
  CodeExample,
  FixtureLink,
  KnowledgeIndex,
  Link,
  RuleEntry,
  RuleSource,
} from './types.js';
import { verifyPlan, type VerifyPlan, type VerifyTarget } from './verify.js';

export interface RuleExplanation {
  id: string;
  title: string;
  source: RuleSource;
  engine: string;
  layer: string;
  tier: Tier;
  tierNote?: string;
  /** Every success criterion with its W3C Understanding link. */
  wcag: ScRef[];
  /** What the rule checks (Markdown). */
  whatItChecks: string;
  /** Why it matters: the WCAG criteria it maps to and the people it affects (Markdown). */
  whyItMatters: string;
  whoItAffects?: string;
  /** When the rule reports each tier (Markdown). */
  tiers?: string;
  /** How to fix it, with code where the doc has it (Markdown). */
  howToFix: string;
  codeExamples: CodeExample[];
  /** Correct-pattern pages: they produce no findings. */
  correctPattern: FixtureLink[];
  /**
   * The rule page's correct pattern, with its code (Markdown). The correct-pattern fixture contains
   * that code, so it is proven to produce no findings. Only rule pages with a "Correct pattern"
   * section have it (our axe rule pages).
   */
  correctPatternExample?: string;
  /** Pages with the seeded barrier. */
  barrierExamples: FixtureLink[];
  question?: string;
  howDetected?: string;
  limitations?: string;
  /** The rule page's "Retest" section (Markdown), when it has one. */
  retest?: string;
  /** The rule page's "Further reading" section (Markdown), when it has one. */
  furtherReading?: string;
  howToVerify: VerifyPlan;
  docUrl: string;
  links: Link[];
  note: string;
}

function whyItMatters(rule: RuleEntry, wcag: ScRef[]): string {
  const scs = wcag.map(scLabel).join('; ');
  const who = rule.sections.whoItAffects ?? rule.description;
  return `A barrier under WCAG ${scs || rule.wcag.join(', ')}. ${who}`.trim();
}

/** Everything known about a rule, plus how to verify a fix (optionally for a concrete target). */
export function explainRuleEntry(rule: RuleEntry, target?: VerifyTarget): RuleExplanation {
  const wcag = scRefs(rule.wcag);
  const s = rule.sections;
  return {
    id: rule.id,
    title: rule.title,
    source: rule.source,
    engine: rule.engine,
    layer: rule.layer,
    tier: rule.tier,
    ...(rule.tierNote ? { tierNote: rule.tierNote } : {}),
    wcag,
    whatItChecks: s.whatItCatches ?? rule.description,
    whyItMatters: whyItMatters(rule, wcag),
    ...(s.whoItAffects ? { whoItAffects: s.whoItAffects } : {}),
    ...(s.tiers ? { tiers: s.tiers } : {}),
    howToFix: s.howToFix ?? rule.fix,
    codeExamples: rule.codeExamples,
    correctPattern: rule.fixtures.filter((f) => f.kind === 'ok'),
    ...(s.correctPattern ? { correctPatternExample: s.correctPattern } : {}),
    barrierExamples: rule.fixtures.filter((f) => f.kind === 'barrier'),
    ...(rule.question ? { question: rule.question } : {}),
    ...(s.howDetected ? { howDetected: s.howDetected } : {}),
    ...(s.limitations ? { limitations: s.limitations } : {}),
    ...(s.retest ? { retest: s.retest } : {}),
    ...(s.furtherReading ? { furtherReading: s.furtherReading } : {}),
    howToVerify: verifyPlan(rule, rule.id, target),
    docUrl: rule.doc.url,
    links: [
      { label: `Clear A11Y rule page: ${rule.id}`, url: rule.doc.url },
      ...wcag.map((c) => ({ label: `W3C Understanding ${scLabel(c)}`, url: c.understanding })),
      ...rule.links,
    ],
    note: NOT_CONFORMANCE,
  };
}

/** Explains a rule by id (see findRule for accepted forms). Undefined when there is no such rule. */
export function explainRule(
  id: string,
  index: KnowledgeIndex = KNOWLEDGE,
): RuleExplanation | undefined {
  const rule = findRule(id, index);
  return rule ? explainRuleEntry(rule) : undefined;
}
