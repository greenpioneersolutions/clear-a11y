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
