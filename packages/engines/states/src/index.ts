export { createStatesEngine, ENGINE_NAME } from './lib/engine.js';
export {
  discoverStates,
  MAX_SKIPPED_CONTROLS,
  surveyFlowControls,
  tryCandidate,
  uniqueSkipped,
  withoutCommitLike,
  type DiscoverHooks,
  type SkippedControl,
} from './lib/discover.js';
export {
  contentSignature,
  discoverNestedStates,
  isDismissName,
  MAX_TRIES_PER_STATE,
  nestedCandidates,
  nestedLabel,
  type NestedOptions,
  type NestedResult,
  type NestedSeed,
  type PointerStepAction,
} from './lib/nested.js';
export {
  planSwitches,
  switchedText,
  MAX_SWITCH_TRIES,
  type LanguageTargetOf,
  type SwitchPlan,
} from './lib/language-switches.js';
export type { SwitchControl, SelectSwitchControl } from './lib/language-in-page.js';
export {
  discoverHoverMenus,
  hasHoverMenuTriggers,
  hoverMenuOf,
  uniqueMenus,
  type HoverMenu,
  type HoverMenuDiscovery,
  type HoverMenuLink,
  type HoverMenuOptions,
} from './lib/hover-menus.js';
export type { StateDescriptor, StateKind, StateAction, StepAction } from './lib/descriptor.js';
export { STATE_KINDS } from './lib/descriptor.js';
export {
  resolveStatesOptions,
  StatesOptionsSchema,
  type StatesOptions,
  type StatesOptionsInput,
} from './lib/options.js';
export { stateId, uniqueId, slug } from './lib/state-id.js';
export { visibleSetDiff, newTexts, type VisibleSetDiff } from './lib/visible-set-diff.js';
export { classifyState, significant, type Candidate, type Revealed } from './lib/classify.js';
export { invalidValueFor, type FieldInfo } from './lib/invalid-value.js';
export {
  COMMIT_PHRASES,
  DESTRUCTIVE_NAME,
  isCommitLikeName,
  isDestructiveName,
  nameWords,
  shouldAbort,
  sameDocument,
  installRouteGuard,
  type RequestInfo,
} from './lib/safety.js';
export { rules } from './rules/index.js';
