export { createStaticEngine, ENGINE_NAME } from './lib/engine.js';
export {
  mapAxeResults,
  axeTargetToSelector,
  wcagFromTags,
  inFrame,
  AXE_TAGS,
  AXE_DISABLED_RULES,
} from './lib/map-axe.js';
export { axeRuleCatalog, AXE_VERSION, type AxeRuleInfo } from './lib/catalog.js';
export { rules } from './rules/index.js';
