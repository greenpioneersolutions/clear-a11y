/**
 * Browser-safe entry: rule explanations and WCAG references only. Imports nothing from Node
 * (`node:*`), so a browser extension can bundle it.
 */
export { explainRule, type RuleExplanation } from './lib/explain.js';
export { findRule } from './lib/rules.js';
export { NOT_CONFORMANCE, scLabel, scRefs, type ScRef } from './lib/sc.js';

const DOCS_RULES_URL = 'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/';

/** Public docs page for a rule id such as "static/image-alt". */
export function ruleDocUrl(ruleId: string): string {
  return `${DOCS_RULES_URL}${ruleId}/`;
}
