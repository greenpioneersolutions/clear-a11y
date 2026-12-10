import { createProvider } from '@clear-a11y/ai';
import { resolveConfig } from '@clear-a11y/core';
import { createEngines, ENGINE_REGISTRY, type EngineRegistration } from './engines.js';

vi.mock('@clear-a11y/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@clear-a11y/ai')>();
  return { ...real, createProvider: vi.fn(real.createProvider) };
});

const created = vi.mocked(createProvider);

/** Any real engine, for registrations that only want to see `shared`. */
const someEngine: EngineRegistration['create'] = (config, shared) => {
  const reg = ENGINE_REGISTRY.find((r) => r.key === 'static');
  if (!reg) throw new Error('static engine not registered');
  return reg.create(config, shared);
};

const personas = {
  tasks: [
    {
      id: 'pay',
      goal: 'Pay',
      match: 'checkout',
      constraint: 'keyboard-only',
      steps: [{ name: 'Pay now' }],
      success: { text: 'Paid' },
    },
  ],
};

beforeEach(() => {
  created.mockClear();
});

describe('createEngines: one AI provider per scan', () => {
  it('creates one provider and shares it between the AI judges and the persona engine', () => {
    const names = createEngines(resolveConfig({ ai: { provider: 'mock' }, personas })).map(
      (e) => e.name,
    );
    expect(names).toEqual(expect.arrayContaining(['ai-judges', 'persona']));
    // A lockdown breach latches inside one provider: two providers would let one engine keep sending page text.
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('hands every registration the same provider instance', () => {
    const seen: unknown[] = [];
    const probe = (key: string): EngineRegistration => ({
      key,
      create: (config, shared) => {
        seen.push(shared.provider());
        return someEngine(config, shared);
      },
    });
    createEngines(resolveConfig({ ai: { provider: 'mock' } }), undefined, [probe('a'), probe('b')]);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeDefined();
    expect(seen[0]).toBe(seen[1]);
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('creates a new provider for each scan', () => {
    const config = resolveConfig({ ai: { provider: 'mock' } });
    createEngines(config);
    createEngines(config);
    expect(created).toHaveBeenCalledTimes(2);
  });

  it('creates no provider when ai.provider is none, even for the persona engine', () => {
    let fromShared: unknown = 'not called';
    const probe: EngineRegistration = {
      key: 'probe',
      create: (config, shared) => {
        fromShared = shared.provider();
        return someEngine(config, shared);
      },
    };
    expect(createEngines(resolveConfig({ personas })).map((e) => e.name)).toContain('persona');
    createEngines(resolveConfig({}), undefined, [probe]);
    expect(fromShared).toBeUndefined();
    expect(created).not.toHaveBeenCalled();
  });

  it('creates no provider when no enabled engine needs one', () => {
    createEngines(resolveConfig({ ai: { provider: 'mock' } }), ['static', 'keyboard']);
    expect(created).not.toHaveBeenCalled();
  });
});
