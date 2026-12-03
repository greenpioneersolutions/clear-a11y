import {
  explainRule,
  getAriaPattern,
  listRules,
  lookupWcag,
  type AriaPatternName,
  type RuleFilters,
} from '@clear-a11y/knowledge';

export const explainRuleOutput = (args: { ruleId: string }) => explainRule(args.ruleId);
export const lookupWcagOutput = (args: { query: string }) => lookupWcag(args.query);
export const ariaPatternOutput = (args: { name: AriaPatternName }) => getAriaPattern(args.name);
export const listRulesOutput = (args: RuleFilters) => listRules(args);
