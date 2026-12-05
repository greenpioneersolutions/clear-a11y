import type { RuleMeta } from '@clear-a11y/core';
import { ambiguousNameRule } from './ambiguous-name.js';
import { hiddenFromNumbersRule } from './hidden-from-numbers.js';
import { noMatchRule } from './no-match.js';
import { noVisibleLabelRule } from './no-visible-label.js';
import { nonActionableMatchRule } from './non-actionable-match.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  ambiguousNameRule,
  hiddenFromNumbersRule,
  noMatchRule,
  noVisibleLabelRule,
  nonActionableMatchRule,
];
