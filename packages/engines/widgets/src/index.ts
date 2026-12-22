export { createWidgetsEngine, ENGINE_NAME, planWidgets, runsInState } from './lib/engine.js';
export { WidgetsConfigSchema, parseWidgetsConfig, type WidgetsConfig } from './lib/config.js';
export { classifyWidgets, type Detection, type RawElement } from './lib/detect.js';
export { problemsToFindings } from './lib/findings.js';
export { reachability, type Reachability, type RovingItem } from './lib/roving.js';
export { KEYBOARD_CONTRACTS } from './lib/contracts/index.js';
export {
  WIDGET_KINDS,
  type ContractCheck,
  type KeyboardContract,
  type Problem,
  type RevealPair,
  type Step,
  type Widget,
  type WidgetKind,
} from './lib/types.js';
export { rules } from './rules/index.js';
export { evaluateTabsKeyboard } from './rules/tabs-keyboard.js';
export { evaluateTabsSelectedState } from './rules/tabs-selected-state.js';
export { evaluateMenuButton, evaluateMenubar } from './rules/menu-keyboard.js';
export { evaluateCombobox } from './rules/combobox-keyboard.js';
export { evaluateListbox } from './rules/listbox-keyboard.js';
export { evaluateDialog } from './rules/dialog-initial-focus.js';
export { evaluateDisclosure } from './rules/disclosure-keyboard.js';
export { evaluateGrid } from './rules/grid-keyboard.js';
export { activationVerdict, type ActivationObservation } from './rules/custom-control-keyboard.js';
export {
  evaluateUnmarked,
  type RevealResult,
  type UnmarkedKind,
  type UnmarkedObservation,
} from './rules/unmarked-widget-keyboard.js';
export { classifyCustomControls, type RawControl } from './lib/contracts/custom-control.js';
export { classifyUnmarked, type RawPair } from './lib/contracts/unmarked.js';
export { compareDragSnapshots, DRAG_SEQUENCES, type DragSnapshot } from './lib/contracts/drag.js';
export {
  dragKeyboardRule,
  evaluateDragKeyboard,
  groupDragCandidates,
  isMoveName,
  needsKeyTrial,
  type DragGroup,
  type DragKind,
  type DragObservation,
  type KeyTrial,
  type RawDragCandidate,
} from './rules/drag-keyboard.js';
export {
  evaluateWidgetRelationships,
  widgetRelationshipsRule,
  type WidgetRelationshipsOptions,
} from './rules/widget-relationships.js';
export { checkWidgetSnippet, type SnippetCheck } from './lib/schema/index.js';
export { parseSnippet, MAX_SNIPPET_LENGTH, type ParsedSnippet } from './lib/schema/snippet.js';
export { roleOf } from './lib/schema/roles.js';
export { RELATIONSHIP_REQUIREMENTS } from './lib/schema/requirements.js';
export type { RelationshipRequirement, SchemaNode, SchemaProblemKind } from './lib/schema/types.js';
