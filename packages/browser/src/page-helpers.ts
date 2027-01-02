/**
 * Browser-safe entry: the in-page helpers and the pure label-text functions. Unlike the package index, importing this does not
 * pull in Playwright, so it can be bundled into a Chrome extension content script.
 */
export { installHelpers } from './helpers.js';
export type { InstallHelpersOptions } from './helpers.js';
export {
  clipPathHidesAll,
  clipRectHidesAll,
  isHiddenPiece,
  isIconFont,
  isIconPiece,
  primaryFontFamily,
  renderedLabelText,
  stripTrailingHint,
  suggestName,
} from './label-text.js';
export type { ClipBox, LabelPiece } from './label-text.js';
export {
  hasUnspacedScript,
  labelWords,
  matchLabel,
  nameHasLabel,
  normalizeLabelText,
  stripTrailingShortcut,
} from './label-words.js';
export type { LabelMatch } from './label-words.js';
