import { silentLogger, type PageContext } from '@clear-a11y/browser';
import { resolveConfig, type IncompletePageReason } from '@clear-a11y/core';
import type { PersonaOptionsInput } from './config.js';
import { createPersonaEngine } from './engine.js';
import { runPersona } from './run-persona.js';
import type { PersonaRun } from './types.js';

// The executor drives a real browser; these tests only cover what the engine does with its result.
vi.mock('./run-persona.js', () => ({ runPersona: vi.fn() }));

const URL_ = 'http://127.0.0.1:4173/persona/checkout.html';

const task = (planner: 'deterministic' | 'ai' = 'deterministic') => ({
  id: 'pay',
  goal: 'Pay for the order',
  match: '/persona/checkout',
  constraint: 'keyboard-only' as const,
  success: { text: 'Thank you' },
  steps: [{ name: 'Pay now' }],
  planner,
});

const ctxFor = (): PageContext => {
  const page = {
    route: vi.fn(async () => undefined),
    unroute: vi.fn(async () => undefined),
  };
  return {
    page: page as unknown as PageContext['page'],
    url: URL_,
    state: 'default',
    stateMeta: { kind: 'default' },
    viewport: { name: 'desktop', width: 1280, height: 800 },
    config: resolveConfig({}),
    artifacts: { save: async () => 'artifacts/trace.json' },
    log: silentLogger,
  };
};

const run = (outcome: PersonaRun['outcome']): PersonaRun => ({
  taskId: 'pay',
  constraint: 'keyboard-only',
  planner: 'deterministic',
  outcome,
  trace: [],
  focusPath: [],
});

const engineFor = (personas: PersonaOptionsInput) =>
  createPersonaEngine(resolveConfig({ personas }), undefined, { settleMs: 0 });

beforeEach(() => {
  vi.mocked(runPersona).mockReset();
});

describe('createPersonaEngine: incomplete families', () => {
  it('reports nothing when every task finished, even blocked', async () => {
    vi.mocked(runPersona).mockResolvedValue(
      run({
        status: 'blocked',
        steps: 3,
        block: { cause: 'unreachable', reason: 'Tab never reached it.', measured: true },
      }),
    );
    const engine = engineFor({ tasks: [task()] });
    const findings = await engine.run(ctxFor());
    expect(findings).toHaveLength(1);
    expect(engine.incompleteFamilies()).toEqual([]);
  });

  it('reports persona when a task is skipped: the AI planner without a provider', async () => {
    const engine = engineFor({ tasks: [task('ai')] });
    expect(await engine.run(ctxFor())).toEqual([]);
    expect(runPersona).not.toHaveBeenCalled();
    expect(engine.incompleteFamilies()).toEqual(['persona']);
  });

  it('reports persona when a task throws, and keeps it for the rest of the scan', async () => {
    vi.mocked(runPersona).mockRejectedValueOnce(new Error('page crashed'));
    const engine = engineFor({ tasks: [task()] });
    expect(await engine.run(ctxFor())).toEqual([]);
    expect(engine.incompleteFamilies()).toEqual(['persona']);
    vi.mocked(runPersona).mockResolvedValueOnce(run({ status: 'success', steps: 2 }));
    await engine.run(ctxFor());
    expect(engine.incompleteFamilies()).toEqual(['persona']);
  });

  it('reports nothing on pages no task matches', async () => {
    const engine = engineFor({ tasks: [task('ai')] });
    await engine.run({ ...ctxFor(), url: 'http://127.0.0.1:4173/about.html' });
    expect(engine.incompleteFamilies()).toEqual([]);
  });
});

describe('createPersonaEngine: per-page gaps', () => {
  const recordingCtx = () => {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    const ctx: PageContext = {
      ...ctxFor(),
      reportIncomplete: (reason, options) => reports.push({ reason, ...options }),
    };
    return { ctx, reports };
  };

  it('reports this page view incomplete when a task is skipped', async () => {
    const { ctx, reports } = recordingCtx();
    await engineFor({ tasks: [task('ai')] }).run(ctx);
    expect(reports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports this page view incomplete when a task throws', async () => {
    vi.mocked(runPersona).mockRejectedValueOnce(new Error('page crashed'));
    const { ctx, reports } = recordingCtx();
    await engineFor({ tasks: [task()] }).run(ctx);
    expect(reports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports nothing when every task finished', async () => {
    vi.mocked(runPersona).mockResolvedValueOnce(run({ status: 'success', steps: 2 }));
    const { ctx, reports } = recordingCtx();
    await engineFor({ tasks: [task()] }).run(ctx);
    expect(reports).toEqual([]);
  });
});
