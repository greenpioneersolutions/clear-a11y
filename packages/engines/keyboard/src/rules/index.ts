import type { RuleMeta } from '@clear-a11y/core';
import { pointerOnlyStateRule } from './pointer-only-state.js';
import { focusIndicatorContrastRule } from './focus-indicator-contrast.js';
import { titleOnlyContentRule } from './title-only-content.js';
import { focusNotVisibleForcedColorsRule } from './focus-not-visible-forced-colors.js';
import { windowOpenedOnLoadRule } from './window-opened-on-load.js';
import { focusOrderOpenedContentRule } from './focus-order-opened-content.js';
import { doubleClickOnlyRule } from './double-click-only.js';
import { hoverOnlyContentRule } from './hover-only-content.js';
import { skipLinkLateRule } from './skip-link-late.js';
import { focusInvisibleRunRule } from './focus-invisible-run.js';
import { hoverLinkUnreachableRule } from './hover-link-unreachable.js';
import { overlayFocusNotContainedRule } from './overlay-focus-not-contained.js';
import { iframeExcludedFromTabOrderRule } from './iframe-excluded-from-tab-order.js';
import { focusRemovedRule } from './focus-removed.js';
import { contextChangeOnFocusRule } from './context-change-on-focus.js';
import { skipLinkMissingRule } from './skip-link-missing.js';
import { skipLinkBrokenRule } from './skip-link-broken.js';
import { overlayFocusNotMovedRule } from './overlay-focus-not-moved.js';
import { focusNotReturnedRule } from './focus-not-returned.js';
import { escapeDoesNotCloseRule } from './escape-does-not-close.js';
import { clickNotFocusableRule } from './click-not-focusable.js';
import { keyboardTrapRule } from './keyboard-trap.js';
import { focusObscuredRule } from './focus-obscured.js';
import { focusNotVisibleRule } from './focus-not-visible.js';
import { focusOrderBackwardRule } from './focus-order-backward.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  pointerOnlyStateRule,
  focusIndicatorContrastRule,
  titleOnlyContentRule,
  focusNotVisibleForcedColorsRule,
  windowOpenedOnLoadRule,
  focusOrderOpenedContentRule,
  doubleClickOnlyRule,
  hoverOnlyContentRule,
  skipLinkLateRule,
  focusInvisibleRunRule,
  hoverLinkUnreachableRule,
  overlayFocusNotContainedRule,
  iframeExcludedFromTabOrderRule,
  focusRemovedRule,
  contextChangeOnFocusRule,
  skipLinkMissingRule,
  skipLinkBrokenRule,
  overlayFocusNotMovedRule,
  focusNotReturnedRule,
  escapeDoesNotCloseRule,
  clickNotFocusableRule,
  keyboardTrapRule,
  focusObscuredRule,
  focusNotVisibleRule,
  focusOrderBackwardRule,
];
