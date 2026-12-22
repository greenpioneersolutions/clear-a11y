import type { RuleMeta } from '@clear-a11y/core';
import { colorWithoutBackgroundRule } from './color-without-background.js';
import { frameNameMismatchRule } from './frame-name-mismatch.js';
import { frameSameNameDifferentContentRule } from './frame-same-name-different-content.js';
import { metaViewportZoomBlockedRule } from './meta-viewport-zoom-blocked.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  colorWithoutBackgroundRule,
  frameNameMismatchRule,
  frameSameNameDifferentContentRule,
  metaViewportZoomBlockedRule,
];
