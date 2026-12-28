import type { RuleMeta } from '@clear-a11y/core';
import { errorSuggestionMissingRule } from './error-suggestion-missing.js';
import { errorMessageHiddenRule } from './error-message-hidden.js';
import { errorNamesNoFieldRule } from './error-names-no-field.js';
import { focusLostAfterChangeRule } from './focus-lost-after-change.js';
import { altNotUpdatedRule } from './alt-not-updated.js';
import { formatCueMissingRule } from './format-cue-missing.js';
import { vanishingLabelRule } from './vanishing-label.js';
import { chartColorOnlyRule } from './chart-color-only.js';
import { colorCodedContentRule } from './color-coded-content.js';
import { requiredColorOnlyRule } from './required-color-only.js';
import { selectedColorOnlyRule } from './selected-color-only.js';
import { validColorOnlyRule } from './valid-color-only.js';
import { errorColorOnlyRule } from './error-color-only.js';
import { contextChangeOnInputRule } from './context-change-on-input.js';
import { expandedStateMismatchRule } from './expanded-state-mismatch.js';
import { errorNotInTextRule } from './error-not-in-text.js';
import { errorNotAssociatedRule } from './error-not-associated.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  errorSuggestionMissingRule,
  errorMessageHiddenRule,
  errorNamesNoFieldRule,
  focusLostAfterChangeRule,
  altNotUpdatedRule,
  formatCueMissingRule,
  vanishingLabelRule,
  chartColorOnlyRule,
  colorCodedContentRule,
  requiredColorOnlyRule,
  selectedColorOnlyRule,
  validColorOnlyRule,
  errorColorOnlyRule,
  contextChangeOnInputRule,
  expandedStateMismatchRule,
  errorNotInTextRule,
  errorNotAssociatedRule,
];
