import type { RuleMeta } from '@clear-a11y/core';
import { keyboardRules } from './keyboard.js';
import { platformRules } from './platform.js';
import { structureRules } from './structure.js';
import { visualRules } from './visual.js';

/** Every native rule (`native/*`). Docs pages live in docs/rules/native/. */
export const rules: RuleMeta[] = [
  ...structureRules,
  ...visualRules,
  ...keyboardRules,
  ...platformRules,
];
