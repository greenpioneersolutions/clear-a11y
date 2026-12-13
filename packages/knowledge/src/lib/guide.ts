import type { Finding } from '@clear-a11y/core';
import { KNOWLEDGE } from './data.js';
import { findRule } from './rules.js';
import type { KnowledgeIndex, RuleEntry } from './types.js';

/** True when the rule has a page of its own, not only its family's shared overview. */
export const hasOwnPage = (rule: RuleEntry): boolean => !rule.doc.shared;

export interface RuleGuide {
  /** The rule whose page guides the fix. */
  rule: RuleEntry;
  /** The finding's own rule, when the index knows it. */
  own?: RuleEntry;
  /** True when `rule` is not the finding's own rule: a merged finding (ADR 0005). */
  merged: boolean;
}

/** Rule ids folded into a finding by the runner's overlap merge (ADR 0005). */
export function alsoReportedBy(finding: Pick<Finding, 'evidence'>): string[] {
  const value = finding.evidence.data?.['alsoReportedBy'];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * The rule whose page should guide the fix for a finding. Usually the finding's own rule. A finding
 * that merged overlapping rules (ADR 0005, `evidence.data.alsoReportedBy`) shows our rule page
 * first: the first of its rules that is one of our engine rules with its own page, then any rule
 * with its own page (one of our axe rule pages), then its own rule. Undefined when the index knows
 * none of them.
 */
export function ruleGuide(
  finding: Pick<Finding, 'ruleId' | 'evidence'>,
  index: KnowledgeIndex = KNOWLEDGE,
): RuleGuide | undefined {
  const byId = (id: string) => findRule(id, index);
  const own = byId(finding.ruleId);
  const candidates = [own, ...alsoReportedBy(finding).map(byId)].filter(
    (r): r is RuleEntry => r !== undefined,
  );
  const rule =
    candidates.find((r) => r.source === 'engine' && hasOwnPage(r)) ??
    candidates.find(hasOwnPage) ??
    own ??
    candidates[0];
  if (!rule) return undefined;
  return { rule, ...(own ? { own } : {}), merged: rule !== own };
}
