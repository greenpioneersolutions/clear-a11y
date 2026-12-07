import type { ClearA11yConfig } from '@clear-a11y/core';
import type { NativeEngine } from '@clear-a11y/device';
import { createNativeAiEngine, createProvider } from '@clear-a11y/ai';
import { createNativeEngine } from '@clear-a11y/engine-native';

/**
 * The engines an app scan runs on every captured screen: the deterministic native engine, plus
 * the native AI judges only when the user configured a provider. With the default `none`,
 * nothing is created and no app content can leave the machine.
 */
export function nativeEngines(config: ClearA11yConfig): NativeEngine[] {
  const engines: NativeEngine[] = [createNativeEngine()];
  if (config.ai.provider !== 'none') {
    engines.push(createNativeAiEngine(config, createProvider(config.ai)));
  }
  return engines;
}
