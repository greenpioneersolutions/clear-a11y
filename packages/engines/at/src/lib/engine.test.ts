import type { PageContext } from '@clear-a11y/browser';
import { createAtEngine, ENGINE_NAME, phasesFor } from './engine.js';
import { parseAtConfig } from './config.js';
import { Prober } from './probes.js';

describe('createAtEngine', () => {
  it('exposes the engine name and mutates the page (it presses buttons)', () => {
    const engine = createAtEngine();
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBeUndefined();
  });

  it('runs on a recorded flow step, where it only reads the page (ADR 0035)', () => {
    expect(createAtEngine().runsOnFlowSteps).toBe(true);
    // A flow step never starts the probes, which load the page's address again.
    expect(phasesFor({ state: 'shop/checkout', stateMeta: { kind: 'flow' } })).toEqual({
      tree: true,
      titles: false,
      buttons: false,
      forms: false,
      replay: false,
    });
  });
});

describe('phasesFor', () => {
  it('probes buttons and forms, and reads the title, only in the default state', () => {
    expect(phasesFor({ state: 'default' })).toEqual({
      tree: true,
      titles: true,
      buttons: true,
      forms: true,
      replay: false,
    });
    expect(phasesFor({ state: 'dialog:open#x', stateMeta: { kind: 'dialog' } })).toMatchObject({
      tree: true,
      titles: false,
      buttons: false,
      forms: false,
      replay: false,
    });
  });

  it('replays form-invalid and form-empty states with the recorder', () => {
    const replay = async () => undefined;
    expect(
      phasesFor({ state: 'form-invalid#signup', stateMeta: { kind: 'form-invalid', replay } }),
    ).toMatchObject({ buttons: false, forms: false, replay: true });
    expect(phasesFor({ state: 'form-empty#x', stateMeta: { kind: 'form-empty' } }).replay).toBe(
      false,
    );
  });
});

describe('parseAtConfig', () => {
  it('defaults guidepup to false and keeps probes on', () => {
    expect(parseAtConfig(undefined)).toMatchObject({
      guidepup: false,
      probeButtons: 20,
      probeForms: 3,
    });
    expect(() => parseAtConfig({ probeButtons: -1 })).toThrow();
  });
});

describe('Prober time budget (ADR 0026)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const prober = (budgetMs: number, reportIncomplete: (reason: string) => void) =>
    new Prober(
      { config: { timeoutMs: 30_000 }, reportIncomplete } as unknown as PageContext,
      parseAtConfig({ budgetMs }),
    );

  it('reports the page once when the budget runs out', () => {
    vi.useFakeTimers({ now: 0 });
    const seen: string[] = [];
    const p = prober(100, (r) => seen.push(r));
    expect(p.outOfTime()).toBe(false);
    vi.setSystemTime(101);
    expect(p.outOfTime()).toBe(true);
    expect(p.outOfTime()).toBe(true);
    expect(seen).toEqual(['time-budget']);
  });

  it('reports nothing while there is time left', () => {
    vi.useFakeTimers({ now: 0 });
    const seen: string[] = [];
    const p = prober(20_000, (r) => seen.push(r));
    vi.setSystemTime(19_999);
    expect(p.outOfTime()).toBe(false);
    expect(seen).toEqual([]);
  });

  it('works without the hook (unit tests, other hosts)', () => {
    vi.useFakeTimers({ now: 0 });
    const p = new Prober(
      { config: { timeoutMs: 30_000 } } as unknown as PageContext,
      parseAtConfig({ budgetMs: 1 }),
    );
    vi.setSystemTime(5);
    expect(p.outOfTime()).toBe(true);
  });
});
