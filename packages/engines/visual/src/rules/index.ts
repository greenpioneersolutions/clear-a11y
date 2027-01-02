import type { RuleMeta } from '@clear-a11y/core';
import { stateIndicatorContrastRule } from './state-indicator-contrast.js';
import { flashThresholdRule } from './flash-threshold.js';
import { graphicContrastRule } from './graphic-contrast.js';
import { hoverContentOffScreenRule } from './hover-content-off-screen.js';
import { hoverFocusTextContrastRule } from './hover-focus-text-contrast.js';
import { textSpacingControlLostRule } from './text-spacing-control-lost.js';
import { reflowVerticalTextRule } from './reflow-vertical-text.js';
import { reflowFixedTooTallRule } from './reflow-fixed-too-tall.js';
import { generatedTextContrastRule } from './generated-text-contrast.js';
import { placeholderContrastRule } from './placeholder-contrast.js';
import { stateChangeContrastRule } from './state-change-contrast.js';
import { resizeContentLostRule } from './resize-content-lost.js';
import { zoomShortcutBlockedRule } from './zoom-shortcut-blocked.js';
import { symbolContrastRule } from './symbol-contrast.js';
import { textSpacingInlineImportantRule } from './text-spacing-inline-important.js';
import { reflowStickyBarsRule } from './reflow-sticky-bars.js';
import { reflowFixedCutOffRule } from './reflow-fixed-cut-off.js';
import { reflowContentLostRule } from './reflow-content-lost.js';
import { reflowClippedRule } from './reflow-clipped.js';
import { controlTextNotResizedRule } from './control-text-not-resized.js';
import { textNotResizableRule } from './text-not-resizable.js';
import { animatedImageWithoutPauseRule } from './animated-image-without-pause.js';
import { linkColorOnlyRule } from './link-color-only.js';
import { orientationLockedRule } from './orientation-locked.js';
import { motionWithoutPauseRule } from './motion-without-pause.js';
import { targetSizeRule } from './target-size.js';
import { hoverContentNotPersistentRule } from './hover-content-not-persistent.js';
import { hoverContentNotHoverableRule } from './hover-content-not-hoverable.js';
import { hoverContentNotDismissibleRule } from './hover-content-not-dismissible.js';
import { nonTextContrastRule } from './non-text-contrast.js';
import { contrastOverBackgroundRule } from './contrast-over-background.js';
import { textOverlapRule } from './text-overlap.js';
import { textSpacingClippedRule } from './text-spacing-clipped.js';
import { textResizeClippedRule } from './text-resize-clipped.js';
import { reflowTwoDimensionalRule } from './reflow-two-dimensional.js';
import { reflowHorizontalScrollRule } from './reflow-horizontal-scroll.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  stateIndicatorContrastRule,
  flashThresholdRule,
  graphicContrastRule,
  hoverContentOffScreenRule,
  hoverFocusTextContrastRule,
  textSpacingControlLostRule,
  reflowVerticalTextRule,
  reflowFixedTooTallRule,
  generatedTextContrastRule,
  placeholderContrastRule,
  stateChangeContrastRule,
  resizeContentLostRule,
  zoomShortcutBlockedRule,
  symbolContrastRule,
  textSpacingInlineImportantRule,
  reflowStickyBarsRule,
  reflowFixedCutOffRule,
  reflowContentLostRule,
  reflowClippedRule,
  controlTextNotResizedRule,
  textNotResizableRule,
  animatedImageWithoutPauseRule,
  linkColorOnlyRule,
  orientationLockedRule,
  motionWithoutPauseRule,
  targetSizeRule,
  hoverContentNotPersistentRule,
  hoverContentNotHoverableRule,
  hoverContentNotDismissibleRule,
  nonTextContrastRule,
  contrastOverBackgroundRule,
  textOverlapRule,
  textSpacingClippedRule,
  textResizeClippedRule,
  reflowTwoDimensionalRule,
  reflowHorizontalScrollRule,
];
