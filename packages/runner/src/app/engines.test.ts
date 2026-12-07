import { resolveConfig } from '@clear-a11y/core';
import { ENGINE_NAME } from '@clear-a11y/engine-native';
import { nativeEngines } from './engines.js';

describe('nativeEngines', () => {
  it('runs only the deterministic native engine with the default provider (none)', () => {
    const engines = nativeEngines(resolveConfig({}));
    expect(engines.map((e) => e.name)).toEqual([ENGINE_NAME]);
  });

  it('adds the native AI judges when a provider is configured', () => {
    const engines = nativeEngines(resolveConfig({ ai: { provider: 'mock' } }));
    expect(engines).toHaveLength(2);
    expect(engines[0]?.name).toBe(ENGINE_NAME);
    expect(engines[1]?.name).toMatch(/^ai-/);
  });

  it('surfaces a provider configuration error instead of silently skipping the judges', () => {
    expect(() => nativeEngines(resolveConfig({ ai: { provider: 'vertex' } }))).toThrow(/vertex/);
  });
});
