import type { RuleMeta } from '@clear-a11y/core';
import { imageTextNotInAltRule } from './image-text-not-in-alt.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [imageTextNotInAltRule];
