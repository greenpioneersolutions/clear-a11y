export { createKeyboardEngine, ENGINE_NAME } from './lib/engine.js';
export { walkFocus, toFocusStop } from './lib/walker.js';
export type { WalkStop, WalkResult, WalkEnd, WalkOptions, WalkResume } from './lib/walker.js';
export { isBackwardJump, readingOrder, rowOf, sameRow } from './lib/geometry.js';
export type { StopGeometry, BackwardJumpOptions } from './lib/geometry.js';
export {
  contrastRatio,
  relativeLuminance,
  diffStats,
  focusChange,
  maxContrastChange,
  ringContrast,
  type RingContrast,
} from './lib/pixels.js';
export { detectCycle, isStrictSubset } from './lib/trap.js';
export {
  checkHoverLinks,
  tabPressesFor,
  type HoverLinkMenu,
  type HoverReachOptions,
} from './lib/hover-reach.js';
export {
  detectHoverLinkUnreachable,
  keysToTry,
  type HoverLinkFacts,
} from './rules/hover-link-unreachable.js';
export {
  checkStateParity,
  type KeyStep,
  type ParityOutcome,
  type PointerState,
  type PointerStep,
  type StateParityOptions,
  type StateParityResult,
} from './lib/state-parity.js';
export {
  parityKeys,
  parityTally,
  parityVerdict,
  type ParityEntry,
  type ParityFacts,
  type ParityKey,
  type ParityMessageInput,
  type ParityTally,
  type ParityVerdict,
} from './rules/pointer-only-state.js';
export { delegatedSelectors } from './lib/delegation.js';
export { pageChange, sameResult, type PageChange, type PageSignature } from './lib/page-change.js';
export { SCROLL_REGION_REACHED } from './lib/scroll-regions.js';
export {
  classifyHoverOnlyContent,
  type HoverOnlyFacts,
  type KeyboardTarget,
} from './rules/hover-only-content.js';
export { classifyDoubleClick, type DoubleClickFacts } from './rules/double-click-only.js';
export { KeyboardOptionsSchema, parseKeyboardOptions } from './lib/options.js';
export type { KeyboardOptions } from './lib/options.js';
export {
  readLeadingBlock,
  MIN_REPEATED_STOPS,
  type LeadingBlockView,
} from './rules/skip-link-missing.js';
export { rules } from './rules/index.js';
