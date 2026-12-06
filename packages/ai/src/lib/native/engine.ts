import type { ClearA11yConfig, RuleMeta } from '@clear-a11y/core';
import type { NativeEngine } from '@clear-a11y/device';
import type { AiProvider } from '../providers/types.js';

/** Rule metadata of the native AI judges (`ai/native-*`). Filled in by Task 13. */
export const nativeAiRules: RuleMeta[] = [];

/**
 * AI judges for native screens: judgment calls deterministic checks can't make (does this
 * label say what the control does?). Findings are `likely` or `needs-review`, never
 * `violation`. Implemented in Task 13.
 */
export function createNativeAiEngine(
  _config: ClearA11yConfig,
  _provider: AiProvider,
): NativeEngine {
  return { name: 'ai-native-label-quality', run: async () => [] };
}
