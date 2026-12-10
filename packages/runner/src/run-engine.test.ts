import { silentLogger, type Engine, type PageContext } from '@clear-a11y/browser';
import { runEngine, type EngineOutput } from './run-engine.js';

const ctxWith = (
  recordPass: NonNullable<PageContext['recordPass']>,
  reportIncomplete: NonNullable<PageContext['reportIncomplete']>,
): PageContext =>
  ({
    url: 'https://a.test/cart',
    state: 'menu:open#nav',
    viewport: { name: 'mobile', width: 390, height: 844 },
    recordPass,
    reportIncomplete,
  }) as unknown as PageContext;

const options = { config: { timeoutMs: 1_000 }, log: silentLogger };

describe('runEngine: reportIncomplete (ADR 0026)', () => {
  it('tags the report with the engine and the page view, once per page view', async () => {
    const engine: Engine = {
      name: 'engine-widgets',
      run: async (ctx) => {
        ctx.reportIncomplete?.('time-budget');
        ctx.reportIncomplete?.('time-budget');
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    expect(out.incompletePages).toEqual([
      {
        url: 'https://a.test/cart',
        state: 'menu:open#nav',
        viewport: 'mobile',
        engine: 'engine-widgets',
        reason: 'time-budget',
      },
    ]);
    expect(out.errors).toEqual([]);
  });

  it('keeps one entry per rule id, with the most informative reason for each key', async () => {
    const engine: Engine = {
      name: 'engine-keyboard',
      run: async (ctx) => {
        ctx.reportIncomplete?.('cap', { ruleId: 'keyboard/trap' });
        ctx.reportIncomplete?.('time-budget', { ruleId: 'keyboard/focus-not-visible' });
        // Same key, a more informative reason: it replaces the stored one, in place.
        ctx.reportIncomplete?.('time-budget', { ruleId: 'keyboard/trap' });
        ctx.reportIncomplete?.('incomplete', { ruleId: 'keyboard/trap' });
        // Same key, a less informative reason: ignored.
        ctx.reportIncomplete?.('cap', { ruleId: 'keyboard/trap' });
        ctx.reportIncomplete?.('cap', { ruleId: 'keyboard/focus-not-visible' });
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    const view = {
      url: 'https://a.test/cart',
      state: 'menu:open#nav',
      viewport: 'mobile',
      engine: 'engine-keyboard',
    };
    expect(out.incompletePages).toEqual([
      { ...view, reason: 'incomplete', ruleId: 'keyboard/trap' },
      { ...view, reason: 'time-budget', ruleId: 'keyboard/focus-not-visible' },
    ]);
  });

  it('keeps an entry without a rule id apart from ones with a rule id', async () => {
    const engine: Engine = {
      name: 'ai-judges',
      run: async (ctx) => {
        ctx.reportIncomplete?.('cap', { ruleId: 'ai/alt-text' });
        ctx.reportIncomplete?.('incomplete');
        ctx.reportIncomplete?.('time-budget');
        ctx.reportIncomplete?.('incomplete', {});
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    expect(out.incompletePages?.map((e) => [e.reason, e.ruleId])).toEqual([
      ['cap', 'ai/alt-text'],
      ['incomplete', undefined],
    ]);
    expect(out.incompletePages?.[1]).not.toHaveProperty('ruleId');
  });

  it('leaves the list out when the engine reports nothing', async () => {
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine({ name: 'engine-at', run: async () => [] }, ctxWith, out, options);
    expect(out).not.toHaveProperty('incompletePages');
  });

  it('ignores reports with an unknown reason', async () => {
    const engine: Engine = {
      name: 'engine-at',
      run: async (ctx) => {
        // An engine written in plain JavaScript could pass anything.
        (ctx.reportIncomplete as ((reason: string) => void) | undefined)?.('max-states');
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    expect(out).not.toHaveProperty('incompletePages');
  });

  it('records a report with an empty rule id for the whole engine', async () => {
    const engine: Engine = {
      name: 'engine-keyboard',
      run: async (ctx) => {
        ctx.reportIncomplete?.('cap', { ruleId: '' });
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    expect(out.incompletePages).toHaveLength(1);
    expect(out.incompletePages?.[0]).toMatchObject({ engine: 'engine-keyboard', reason: 'cap' });
    expect(out.incompletePages?.[0]).not.toHaveProperty('ruleId');
  });

  it('ignores reports after the engine settled', async () => {
    let late: (() => void) | undefined;
    const engine: Engine = {
      name: 'engine-states',
      run: async (ctx) => {
        late = () => ctx.reportIncomplete?.('time-budget');
        return [];
      },
    };
    const out: EngineOutput = { findings: [], errors: [] };
    await runEngine(engine, ctxWith, out, options);
    late?.();
    expect(out).not.toHaveProperty('incompletePages');
  });

  it('ignores reports from an engine that timed out and kept running', async () => {
    vi.useFakeTimers();
    try {
      let ctxSeen: PageContext | undefined;
      const engine: Engine = {
        name: 'engine-at',
        run: (ctx) => {
          ctxSeen = ctx;
          return new Promise(() => undefined);
        },
      };
      const out: EngineOutput = { findings: [], errors: [] };
      const done = runEngine(engine, ctxWith, out, options);
      await vi.advanceTimersByTimeAsync(1_001);
      await done;
      ctxSeen?.reportIncomplete?.('time-budget');
      expect(out.errors.map((e) => e.engine)).toEqual(['engine-at']);
      expect(out).not.toHaveProperty('incompletePages');
    } finally {
      vi.useRealTimers();
    }
  });
});
