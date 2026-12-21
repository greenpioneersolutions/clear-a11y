export { KNOWLEDGE } from './lib/data.js';
export type {
  CodeExample,
  CoverageSnapshot,
  FamilyEntry,
  FixtureLink,
  KnowledgeIndex,
  Link,
  PatternCheck,
  PatternEntry,
  PatternRelationship,
  RuleEntry,
  RuleSections,
  RuleSource,
  ScCoverage,
} from './lib/types.js';
export { NOT_CONFORMANCE, scLabel, scRefs, type ScRef } from './lib/sc.js';
export { findRule, listRules, suggestRules, type RuleFilter } from './lib/rules.js';
export { explainRule, explainRuleEntry, type RuleExplanation } from './lib/explain.js';
export {
  findCriteria,
  lookupWcag,
  type WcagCoverage,
  type WcagLookup,
  type WcagMatch,
  type WcagRuleRef,
} from './lib/wcag.js';
export { ariaPattern, listPatterns, type PatternExplanation } from './lib/patterns.js';
export { fixGuidance, type FixContext, type FixGuidance } from './lib/fix.js';
export { fixCause, looksLikeSkipLink, type FixCause } from './lib/causes.js';
export { hasOwnPage, ruleGuide, type RuleGuide } from './lib/guide.js';
export { axePageCatalogDrift, type AxeCatalogRule, type AxePageFacts } from './lib/axe-pages.js';
export {
  verifyPlan,
  shellQuote,
  type ToolCall,
  type VerifyPlan,
  type VerifyTarget,
} from './lib/verify.js';
export { explain, type ExplainResult } from './lib/query.js';
export {
  renderFixGuidance,
  renderPattern,
  renderRuleExplanation,
  renderRuleList,
  renderWcagLookup,
  type FixRenderOptions,
} from './lib/render.js';
export {
  fixBundle,
  readRepoSource,
  renderFixBundle,
  sourceSnippet,
  sourceLanguage,
  locationKey,
  BUNDLE_UNTRUSTED_NOTICE,
  DEFAULT_CONTEXT_LINES,
  MAX_SOURCE_BYTES,
  type BundleFinding,
  type BundlePattern,
  type BundleRule,
  type FixBundle,
  type FixBundleOptions,
  type SourceSnippet,
} from './lib/bundle.js';
