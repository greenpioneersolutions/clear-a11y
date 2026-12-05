import { KNOWLEDGE } from './data.js';
import { explainRule, type RuleExplanation } from './explain.js';
import { suggestRules } from './rules.js';
import type { KnowledgeIndex } from './types.js';
import { lookupWcag, type WcagLookup } from './wcag.js';

export type ExplainResult =
  | { kind: 'rule'; rule: RuleExplanation }
  | { kind: 'wcag'; wcag: WcagLookup }
  | { kind: 'none'; query: string; suggestions: string[] };

const SC_LIKE = /^(wcag\s*|sc\s*)?\d(\.\d{1,2}){0,2}\.?$/i;

/**
 * One entry point for "explain X": a WCAG success criterion ("2.4.7", "2.4"), a rule id
 * ("keyboard/focus-not-visible", "image-alt"), or words of a criterion title ("focus visible").
 */
export function explain(query: string, index: KnowledgeIndex = KNOWLEDGE): ExplainResult {
  const q = query.trim();
  if (SC_LIKE.test(q)) return { kind: 'wcag', wcag: lookupWcag(q, {}, index) };
  const rule = explainRule(q, index);
  if (rule) return { kind: 'rule', rule };
  const wcag = lookupWcag(q, {}, index);
  if (wcag.matches.length) return { kind: 'wcag', wcag };
  return { kind: 'none', query: q, suggestions: suggestRules(q, index) };
}
