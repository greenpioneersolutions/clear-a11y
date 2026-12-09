/**
 * Browser-safe entry: rule explanations and WCAG references only. Imports nothing from Node
 * (`node:*`), so a browser extension can bundle it.
 */
import { KNOWLEDGE } from './lib/data.js';
import { findRule } from './lib/rules.js';

export { explainRule, type RuleExplanation } from './lib/explain.js';
export { findRule } from './lib/rules.js';
export { NOT_CONFORMANCE, scLabel, scRefs, type ScRef } from './lib/sc.js';

/**
 * Public docs page for a rule id such as "static/image-alt". The base is the docs site URL the index
 * was generated with (`homepage` in this package's package.json), so a fork that publishes its own
 * docs site changes it in one place.
 */
export function ruleDocUrl(ruleId: string): string {
  return findRule(ruleId)?.doc.url ?? `${KNOWLEDGE.docsUrl}reference/rules/${ruleId}/`;
}
