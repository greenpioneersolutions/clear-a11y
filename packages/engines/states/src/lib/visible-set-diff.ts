// The visible-set diff lives in @clear-a11y/browser so engines other than states can use it
// (docs/decisions/2026-12-21-visible-change-helper-in-browser.md).
export {
  newTexts,
  visibleSetDiff,
  type Snapshot,
  type TextEntry,
  type VisibleEntry,
  type VisibleSetDiff,
} from '@clear-a11y/browser';
