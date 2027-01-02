import type { Engine, PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  compareWalks,
  createZoomWalkCheck,
  DEFAULT_ZOOM_WALK_MAX_STOPS,
  foldTabWalkLosses,
  isTabWalkTiming,
  lossFinding,
  lossMessage,
  lossQuestion,
  lossTier,
  MAX_LOSS_FINDINGS,
  nameKey,
  pickToggles,
  pressableToggles,
  reflowTabStopLostRule,
  stopSight,
  TAB_WALK_TIMING,
  tabWalkZoomRules,
  textResizeTabStopLostRule,
  toPathStop,
  walkCostMs,
  zoomWalkBudgetMs,
  zoomWalkCheckEnabled,
  zoomWalkOptions,
  type ComparedStop,
  type TabStopLoss,
  type WalkView,
  type ZoomWalkDeps,
} from './tab-walk-zoom.js';
import { textFollowsSetting } from './tab-walk-zoom-page.js';

const DESKTOP = { name: 'desktop', width: 1280, height: 800 };
const NARROW = { width: 320, height: 256 };

let nextIndex = 0;
const stop = (selector: string, name: string, over: Partial<ComparedStop> = {}): ComparedStop => ({
  index: nextIndex++,
  selector,
  name,
  role: 'link',
  rect: { x: 10, y: 10, width: 80, height: 24 },
  client: { x: 10, y: 10, width: 80, height: 24 },
  frame: false,
  hits: ['self', 'self'],
  ...over,
});

const walkOf = (stops: ComparedStop[], end: WalkView['end'] = 'wrapped'): WalkView => ({
  stops,
  end,
});

const views = { base: DESKTOP, after: NARROW };

const silentLog = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

const ctxIn = (
  state = 'default',
  over: {
    config?: Record<string, unknown>;
    viewport?: typeof DESKTOP;
    log?: ReturnType<typeof silentLog>;
  } = {},
  reportIncomplete = vi.fn(),
): PageContext =>
  ({
    url: 'https://a.test/',
    state,
    viewport: over.viewport ?? DESKTOP,
    config: { timeoutMs: 30_000, keyboard: {}, visual: {}, ...over.config },
    reportIncomplete,
    log: over.log ?? silentLog(),
  }) as unknown as PageContext;

/** The data of every timing line a logger received (#507). */
const timingsOf = (log: ReturnType<typeof silentLog>) =>
  log.info.mock.calls
    .filter(([message]) => message === TAB_WALK_TIMING)
    .map(([, data]) => data as Record<string, unknown>);

describe('stopSight', () => {
  it('tells shown stops from hidden, covered, guard and dropped ones', () => {
    expect(stopSight(stop('#a', 'Home'), NARROW)).toEqual({ kind: 'shown' });
    expect(stopSight(stop('#a', 'Home', { transparent: true }), NARROW)).toEqual({
      kind: 'hidden',
      reason: 'transparent',
    });
    expect(stopSight(stop('#a', 'Home', { clipped: true }), NARROW)).toEqual({
      kind: 'hidden',
      reason: 'clipped',
    });
    expect(
      stopSight(stop('#a', 'Home', { client: { x: 400, y: 10, width: 80, height: 24 } }), NARROW),
    ).toEqual({ kind: 'hidden', reason: 'off-screen' });
    expect(
      stopSight(stop('#a', 'Home', { client: { x: 10, y: 10, width: 0, height: 24 } }), NARROW),
    ).toEqual({ kind: 'hidden', reason: 'no-size' });
    expect(stopSight(stop('#a', 'Home', { hits: ['other', 'other'] }), NARROW)).toEqual({
      kind: 'covered',
    });
    expect(stopSight(stop('#a', 'Home', { hits: ['other', 'self'] }), NARROW)).toEqual({
      kind: 'shown',
    });
    expect(
      stopSight(stop('#g', '', { client: { x: 0, y: 0, width: 1, height: 1 } }), NARROW),
    ).toEqual({ kind: 'sentinel' });
    expect(stopSight(stop('#a', 'Home', { dropped: true }), NARROW)).toEqual({ kind: 'dropped' });
    expect(
      stopSight(
        stop('#f', '', { frame: true, client: { x: 900, y: 0, width: 300, height: 200 } }),
        NARROW,
      ),
    ).toEqual({ kind: 'shown' });
  });
});

describe('compareWalks', () => {
  it('reports controls Tab no longer reaches when the new walk saw the whole Tab order', () => {
    const base = walkOf([stop('#home', 'Home'), stop('#help', 'Help'), stop('#shop', 'Shop')]);
    const after = walkOf([stop('#home', 'Home'), stop('#shop', 'Shop')]);
    const cmp = compareWalks(base, after, views);
    expect(cmp.losses.map((l) => [l.selector, l.kind])).toEqual([['#help', 'missing']]);
    expect(cmp.unjudged).toBe(0);
    expect(cmp.added).toEqual([]);
  });

  it("doesn't judge missing controls when the new walk stopped early", () => {
    const base = walkOf([stop('#home', 'Home'), stop('#help', 'Help')]);
    const after = walkOf([stop('#home', 'Home')], 'max');
    const cmp = compareWalks(base, after, views);
    expect(cmp.losses).toEqual([]);
    expect(cmp.unjudged).toBe(1);
  });

  it('reports controls Tab reaches off screen, clipped or covered in the new layout', () => {
    const base = walkOf([stop('#a', 'One'), stop('#b', 'Two'), stop('#c', 'Three')]);
    const after = walkOf([
      stop('#a', 'One', { client: { x: 330, y: 0, width: 80, height: 24 } }),
      stop('#b', 'Two', { clipped: true }),
      stop('#c', 'Three', { hits: ['other', 'other', 'other'] }),
    ]);
    const cmp = compareWalks(base, after, views);
    expect(cmp.losses.map((l) => [l.selector, l.kind, l.reason])).toEqual([
      ['#a', 'hidden', 'off-screen'],
      ['#b', 'hidden', 'clipped'],
      ['#c', 'covered', undefined],
    ]);
    expect(cmp.losses[0]?.after?.client.x).toBe(330);
  });

  it('accepts a shown stop with the same name as the same control (a small-screen copy)', () => {
    const base = walkOf([stop('#desk-help', 'Help')]);
    const after = walkOf([stop('#mobile-help', '  help ')]);
    expect(compareWalks(base, after, views).losses).toEqual([]);
  });

  it('skips stops that were not shown at the scan viewport', () => {
    const base = walkOf([
      stop('#skip', 'Skip', { clipped: true }),
      stop('#guard', '', { client: { x: 0, y: 0, width: 1, height: 1 } }),
      stop('#under', 'Under', { hits: ['other'] }),
    ]);
    expect(compareWalks(base, walkOf([]), views).losses).toEqual([]);
  });

  it('lists shown stops that only the new layout has, as possible replacements', () => {
    const base = walkOf([stop('#home', 'Home'), stop('#help', 'Help')]);
    const after = walkOf([
      stop('#home', 'Home'),
      stop('#menu', 'Menu', { role: 'button' }),
      stop('#ghost', 'Ghost', { transparent: true }),
    ]);
    const cmp = compareWalks(base, after, views);
    expect(cmp.added.map((s) => s.selector)).toEqual(['#menu']);
    expect(cmp.losses.map((l) => l.selector)).toEqual(['#help']);
  });

  it('reports a control once when the walk reached it twice', () => {
    const base = walkOf([stop('#help', 'Help'), stop('#help', 'Help')], 'cycle');
    const cmp = compareWalks(base, walkOf([]), views);
    expect(cmp.losses).toHaveLength(1);
  });
});

describe('pickToggles and lossTier', () => {
  it('keeps menu buttons and disclosures, in order, at most three', () => {
    const facts = ['a', 'b', 'c', 'd', 'e'].map((s, i) => ({
      selector: `#${s}`,
      name: s,
      toggle: i !== 1,
    }));
    expect(pickToggles(facts).map((f) => f.selector)).toEqual(['#a', '#c', '#d']);
  });

  it('opens first what holds the lost controls, then menu-like names, then the rest', () => {
    // Shaped like Starlight at 320 px: the "On this page" summary comes first in Tab order, but
    // the menu button's panel holds most of the lost controls.
    const facts = [
      { selector: '#back', name: 'Back to top', toggle: true },
      { selector: '#toc', name: 'On this page Overview', toggle: true, reveals: 2 },
      { selector: '#share', name: 'Share', toggle: false, menuLike: false },
      { selector: '#more', name: 'More', toggle: true, menuLike: true },
      { selector: '#menu', name: 'Menu', toggle: true, reveals: 5, menuLike: true },
    ];
    expect(pickToggles(facts).map((f) => f.selector)).toEqual(['#menu', '#toc', '#more']);
    expect(pickToggles(facts, 5).map((f) => f.selector)).toEqual([
      '#menu',
      '#toc',
      '#more',
      '#back',
    ]);
  });

  it('is likely with nothing new at the size, needs-review with new controls or when covered', () => {
    const loss: TabStopLoss = {
      selector: '#help',
      name: 'Help',
      role: 'link',
      kind: 'missing',
      before: { index: 1, rect: { x: 0, y: 0, width: 10, height: 10 } },
    };
    expect(lossTier(loss, 0)).toBe('likely');
    expect(lossTier(loss, 1)).toBe('needs-review');
    expect(lossTier({ ...loss, kind: 'covered' }, 0)).toBe('needs-review');
  });
});

describe('messages and questions', () => {
  const loss: TabStopLoss = {
    selector: '#help',
    name: 'Help',
    role: 'link',
    kind: 'missing',
    before: { index: 2, rect: { x: 0, y: 0, width: 40, height: 20 } },
  };

  it('says where, what was lost and who loses it', () => {
    expect(lossMessage('reflow', loss, DESKTOP, { added: [], opened: [] })).toBe(
      'At 320 CSS px wide (400% zoom), Tab no longer reaches the link "Help", which it reaches at 1280 px. Nothing new appears at this size, such as a menu button, that leads to it. Keyboard users who zoom in lose this function.',
    );
    expect(lossMessage('text-size', loss, DESKTOP, { added: ['More'], opened: ['More'] })).toBe(
      'With the browser\'s default text size doubled (200%), Tab no longer reaches the link "Help", which it reaches at the page\'s own text size. New controls appear at this size ("More"); opening "More" from the keyboard did not show it. Keyboard users who enlarge text lose this function.',
    );
  });

  it('asks a yes/no question that ends with the question mark', () => {
    for (const kind of ['missing', 'hidden', 'covered'] as const) {
      for (const mode of ['reflow', 'text-size'] as const) {
        const q = lossQuestion(mode, { ...loss, kind, reason: 'clipped' }, DESKTOP, ['Menu']);
        expect(q.endsWith('?')).toBe(true);
        expect(q).not.toMatch(/\?.+\?$/s);
      }
    }
  });

  it('never claims a page passes or conforms', () => {
    const conformance =
      /\b(the (page|site) (passes|conforms|is accessible|is compliant)|(passes|conforms to|compliant with|meets) (wcag|the success criterion|\d\.\d))/i;
    for (const rule of tabWalkZoomRules) {
      expect(rule.description).not.toMatch(conformance);
      expect(rule.fix).not.toMatch(conformance);
    }
  });

  it('cuts long names short; nameKey stays linear on long white space', () => {
    const long = `${' \t'.repeat(50_000)}x`;
    const start = Date.now();
    expect(nameKey(long)).toBe('x');
    expect(Date.now() - start).toBeLessThan(1_000);
    const msg = lossMessage('reflow', { ...loss, name: 'n'.repeat(200) }, DESKTOP, {
      added: [],
      opened: [],
    });
    expect(msg).toContain('…');
  });
});

describe('lossFinding', () => {
  const ctx = { url: 'https://a.test/', state: 'default', viewport: DESKTOP };
  const loss: TabStopLoss = {
    selector: '#help',
    name: 'Help',
    role: 'link',
    kind: 'hidden',
    reason: 'off-screen',
    before: { index: 2, rect: { x: 0, y: 0, width: 40, height: 20 } },
    after: { index: 2, client: { x: 400, y: 0, width: 40, height: 20 } },
  };
  const walks = { base: walkOf([stop('#help', 'Help')]), after: walkOf([stop('#help', 'Help')]) };

  it('builds a likely 1.4.10 finding with the walk as evidence', () => {
    const f = lossFinding(ctx, 'reflow', loss, { added: [], opened: [], total: 1, walks });
    expect(f.ruleId).toBe(reflowTabStopLostRule.id);
    expect(f.wcag).toEqual(['1.4.10']);
    expect(f.tier).toBe('likely');
    expect(f.engine).toBe('runner');
    expect(f.question).toBeUndefined();
    expect(f.target).toEqual({ selector: '#help', role: 'link', name: 'Help' });
    expect(f.evidence.data).toMatchObject({
      mode: 'reflow',
      layout: '320x256',
      baseViewport: '1280x800',
      kind: 'hidden',
      reason: 'off-screen',
      walk: { baseStops: 1, baseEnd: 'wrapped', afterStops: 1, afterEnd: 'wrapped' },
    });
  });

  it('builds a needs-review 1.4.4 finding with a question when new controls appeared', () => {
    const f = lossFinding(ctx, 'text-size', loss, {
      added: ['More'],
      opened: ['More'],
      total: MAX_LOSS_FINDINGS + 2,
      walks,
    });
    expect(f.ruleId).toBe(textResizeTabStopLostRule.id);
    expect(f.wcag).toEqual(['1.4.4']);
    expect(f.tier).toBe('needs-review');
    expect(f.question?.endsWith('?')).toBe(true);
    expect(f.evidence.data).toMatchObject({
      textSize: '200%',
      newControls: ['More'],
      opened: ['More'],
      lostTotal: MAX_LOSS_FINDINGS + 2,
    });
  });

  it('turns walk stops into focus path evidence', () => {
    expect(
      toPathStop(stop('#x', 'X', { index: 4, rect: { x: 1.4, y: 2.6, width: 3, height: 4 } })),
    ).toEqual({
      index: 4,
      selector: '#x',
      name: 'X',
      role: 'link',
      rect: { x: 1, y: 3, width: 3, height: 4 },
    });
  });
});

describe('foldTabWalkLosses', () => {
  const page = { url: 'https://a.test/', state: 'default', viewport: 'desktop' };
  const visual = createFinding({
    ruleId: 'visual/reflow-content-lost',
    wcag: ['1.4.10'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-visual',
    page,
    target: { selector: '#nav' },
    message: 'gone',
    evidence: { data: { missing: [{ selector: '#nav > a', name: 'Orders' }] } },
  });
  const walkFinding = (selector: string, name: string, viewport = 'desktop'): Finding =>
    createFinding({
      ruleId: reflowTabStopLostRule.id,
      wcag: ['1.4.10'],
      tier: 'likely',
      confidence: 0.75,
      engine: 'runner',
      page: { ...page, viewport },
      target: { selector, name },
      message: 'lost',
      evidence: { data: { kind: 'missing' } },
    });

  it("folds a loss visual already reports into visual's finding, by selector or name", () => {
    const out = foldTabWalkLosses([
      visual,
      walkFinding('#nav > a', 'Orders'),
      walkFinding('#other-orders', 'orders'),
    ]);
    expect(out.map((f) => f.ruleId)).toEqual(['visual/reflow-content-lost']);
    expect(out[0]?.evidence.data?.['tabWalk']).toEqual([
      { selector: '#nav > a', name: 'Orders', kind: 'missing' },
      { selector: '#other-orders', name: 'orders', kind: 'missing' },
    ]);
  });

  it('keeps losses visual did not see, or saw in another page view', () => {
    const out = foldTabWalkLosses([
      visual,
      walkFinding('#filters > button', 'Shoes'),
      walkFinding('#nav > a', 'Orders', 'mobile'),
    ]);
    expect(out.map((f) => f.ruleId)).toEqual([
      'visual/reflow-content-lost',
      reflowTabStopLostRule.id,
      reflowTabStopLostRule.id,
    ]);
    expect(out[0]?.evidence.data?.['tabWalk']).toBeUndefined();
  });

  it('leaves findings alone without a visual finding', () => {
    const list = [walkFinding('#a', 'A')];
    expect(foldTabWalkLosses(list)).toEqual(list);
  });
});

describe('zoomWalkOptions and budget', () => {
  it('reads keyboard.zoomWalkMaxStops and the visual switches', () => {
    expect(zoomWalkOptions({ keyboard: {}, visual: {} })).toEqual({
      maxStops: DEFAULT_ZOOM_WALK_MAX_STOPS,
      modes: ['reflow', 'text-size'],
    });
    expect(zoomWalkOptions({ keyboard: { zoomWalkMaxStops: 0 }, visual: {} }).maxStops).toBe(0);
    expect(zoomWalkOptions({ keyboard: { zoomWalkMaxStops: -3 }, visual: {} }).maxStops).toBe(
      DEFAULT_ZOOM_WALK_MAX_STOPS,
    );
    expect(zoomWalkOptions({ keyboard: {}, visual: { reflow: false } }).modes).toEqual([
      'text-size',
    ]);
    expect(zoomWalkOptions({ keyboard: {}, visual: { textResize: false } }).modes).toEqual([
      'reflow',
    ]);
  });

  it('gives the step 60% of the page time, at most 40 s', () => {
    expect(zoomWalkBudgetMs(30_000)).toBe(18_000);
    expect(zoomWalkBudgetMs(120_000)).toBe(40_000);
    expect(walkCostMs(10)).toBe(1_800);
  });

  it('runs when the keyboard and visual engines both run', () => {
    const e = (name: string) => ({ name, run: async () => [] }) as Engine;
    expect(zoomWalkCheckEnabled([e('engine-keyboard'), e('engine-visual')])).toBe(true);
    expect(zoomWalkCheckEnabled([e('engine-keyboard')])).toBe(false);
    expect(zoomWalkCheckEnabled([e('engine-visual')])).toBe(false);
  });
});

describe('textFollowsSetting', () => {
  it('needs one control whose text grew by a quarter or more', () => {
    expect(textFollowsSetting([16, 14], [32, 14])).toBe(true);
    expect(textFollowsSetting([16, 14], [16, 14])).toBe(false);
    expect(textFollowsSetting([0], [10])).toBe(false);
  });
});

describe('createZoomWalkCheck', () => {
  const base = walkOf([stop('#home', 'Home'), stop('#help', 'Help', { role: 'link' })]);

  const depsWith = (over: Partial<ZoomWalkDeps> & { walks?: WalkView[] } = {}): ZoomWalkDeps => {
    const walks = [...(over.walks ?? [base, walkOf([stop('#home', 'Home')]), base])];
    return {
      precheck: vi.fn(async () => true),
      walk: vi.fn(async () => walks.shift() ?? base),
      inMode: vi.fn(async (_ctx, _mode, fn) => fn()),
      toggles: vi.fn(async () => []),
      open: vi.fn(async () => true),
      reachable: vi.fn(async () => new Set<string>()),
      reload: vi.fn(async () => true),
      ...over,
    };
  };

  it('walks at the scan viewport, at 320 px and at 200% text, and reports what was lost', async () => {
    const deps = depsWith();
    const step = createZoomWalkCheck(deps);
    expect(step.name).toBe('runner');
    expect(step.mutatesPage).toBe(true);
    const findings = await step.run(ctxIn());
    expect(deps.walk).toHaveBeenCalledTimes(3);
    expect(deps.inMode).toHaveBeenCalledWith(expect.anything(), 'reflow', expect.any(Function));
    expect(deps.inMode).toHaveBeenCalledWith(expect.anything(), 'text-size', expect.any(Function));
    expect(findings.map((f) => [f.ruleId, f.target.selector, f.tier])).toEqual([
      [reflowTabStopLostRule.id, '#help', 'likely'],
    ]);
  });

  it('opens a new menu button and reports nothing when it shows the control', async () => {
    const narrow = walkOf([stop('#home', 'Home'), stop('#menu', 'Menu', { role: 'button' })]);
    const deps = depsWith({
      walks: [base, narrow, base],
      toggles: vi.fn(async () => [{ selector: '#menu', name: 'Menu', toggle: true }]),
      reachable: vi.fn(async () => new Set(['#help'])),
    });
    const findings = await createZoomWalkCheck(deps).run(ctxIn());
    expect(findings).toEqual([]);
    expect(deps.toggles).toHaveBeenCalledWith(
      expect.anything(),
      ['#menu'],
      [expect.objectContaining({ selector: '#help', kind: 'missing' })],
    );
    expect(deps.open).toHaveBeenCalledWith(expect.anything(), '#menu');
    // The page was changed by the toggle: loaded again before the text size walk.
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it('tries candidates until every lost control is confirmed, best candidate first', async () => {
    const lostTwo = walkOf([
      stop('#home', 'Home'),
      stop('#help', 'Help'),
      stop('#toc-a', 'Overview'),
    ]);
    const narrow = walkOf([
      stop('#home', 'Home'),
      stop('#toc', 'On this page', { role: 'button' }),
      stop('#menu', 'Menu', { role: 'button' }),
    ]);
    const shown = new Set<string>();
    const deps = depsWith({
      walks: [lostTwo, narrow, lostTwo],
      toggles: vi.fn(async () => [
        { selector: '#toc', name: 'On this page', toggle: true, reveals: 1 },
        { selector: '#menu', name: 'Menu', toggle: true, reveals: 1, menuLike: true },
      ]),
      open: vi.fn(async (_ctx, selector: string) => {
        shown.add(selector === '#menu' ? '#help' : '#toc-a');
        return true;
      }),
      reachable: vi.fn(async () => new Set(shown)),
    });
    expect(await createZoomWalkCheck(deps).run(ctxIn())).toEqual([]);
    expect(vi.mocked(deps.open).mock.calls.map((c) => c[1])).toEqual(['#menu', '#toc']);
    expect(deps.toggles).toHaveBeenCalledWith(
      expect.anything(),
      ['#toc', '#menu'],
      expect.arrayContaining([expect.objectContaining({ selector: '#help' })]),
    );
  });

  it('asks when new controls appear but opening them does not show the control', async () => {
    const narrow = walkOf([stop('#home', 'Home'), stop('#menu', 'Menu', { role: 'button' })]);
    const deps = depsWith({
      walks: [base, narrow, base],
      toggles: vi.fn(async () => [{ selector: '#menu', name: 'Menu', toggle: true }]),
    });
    const [finding] = await createZoomWalkCheck(deps).run(ctxIn());
    expect(finding?.tier).toBe('needs-review');
    expect(finding?.question).toContain('"Menu"');
    expect(finding?.evidence.data?.['opened']).toEqual(['Menu']);
  });

  it('runs in the default state only, and not when turned off', async () => {
    const deps = depsWith();
    const step = createZoomWalkCheck(deps);
    expect(await step.run(ctxIn('menu:open#nav'))).toEqual([]);
    expect(await step.worthRunning(ctxIn('menu:open#nav'))).toBe(false);
    const off = ctxIn('default', { config: { keyboard: { zoomWalkMaxStops: 0 } } });
    expect(await step.run(off)).toEqual([]);
    expect(await step.worthRunning(off)).toBe(false);
    expect(deps.walk).not.toHaveBeenCalled();
    expect(await step.worthRunning(ctxIn())).toBe(true);
  });

  it('skips the 320 px walk at viewports 320 px wide or narrower', async () => {
    const deps = depsWith({ walks: [base, walkOf([stop('#home', 'Home')])] });
    const ctx = ctxIn('default', { viewport: { name: 'tiny', width: 320, height: 640 } });
    await createZoomWalkCheck(deps).run(ctx);
    expect(deps.inMode).toHaveBeenCalledTimes(1);
    expect(deps.inMode).toHaveBeenCalledWith(expect.anything(), 'text-size', expect.any(Function));
  });

  it('reports a capped walk as incomplete for each rule (ADR 0026)', async () => {
    const report = vi.fn();
    const capped = walkOf([stop('#home', 'Home'), stop('#help', 'Help')], 'max');
    const deps = depsWith({ walks: [capped, walkOf([stop('#home', 'Home')], 'max'), capped] });
    const findings = await createZoomWalkCheck(deps).run(ctxIn('default', {}, report));
    expect(findings).toEqual([]);
    expect(report).toHaveBeenCalledWith('cap', { ruleId: reflowTabStopLostRule.id });
    expect(report).toHaveBeenCalledWith('cap', { ruleId: textResizeTabStopLostRule.id });
  });

  it('reports a layout it has no time for as incomplete, without walking it', async () => {
    const report = vi.fn();
    const deps = depsWith();
    const ctx = ctxIn('default', { config: { timeoutMs: 1_000 } }, report);
    await createZoomWalkCheck(deps).run(ctx);
    expect(deps.walk).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('time-budget', { ruleId: reflowTabStopLostRule.id });
    expect(report).toHaveBeenCalledWith('time-budget', { ruleId: textResizeTabStopLostRule.id });
  });

  it('skips a layout the page cannot be put in (text in px, no CDP)', async () => {
    const deps = depsWith({
      inMode: vi.fn(async (_ctx, mode, fn) => (mode === 'text-size' ? undefined : fn())),
      walks: [base, base],
    });
    expect(await createZoomWalkCheck(deps).run(ctxIn())).toEqual([]);
    expect(deps.walk).toHaveBeenCalledTimes(2);
  });

  it(`reports at most ${MAX_LOSS_FINDINGS} controls per layout`, async () => {
    const many = walkOf(Array.from({ length: 8 }, (_, i) => stop(`#l${i}`, `Link ${i}`)));
    const deps = depsWith({ walks: [many, walkOf([]), many] });
    const findings = await createZoomWalkCheck(deps).run(ctxIn());
    expect(findings).toHaveLength(MAX_LOSS_FINDINGS);
    expect(findings[0]?.evidence.data?.['lostTotal']).toBe(8);
  });

  it('reports nothing, and the rule incomplete, when time runs out while opening new controls', async () => {
    const report = vi.fn();
    const real = Date.now.bind(Date);
    let shift = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + shift);
    try {
      const narrow = walkOf([
        stop('#home', 'Home'),
        stop('#menu', 'Menu', { role: 'button' }),
        stop('#more', 'More', { role: 'button' }),
      ]);
      const deps = depsWith({
        walks: [base, narrow, base],
        toggles: vi.fn(async () => [
          { selector: '#menu', name: 'Menu', toggle: true },
          { selector: '#more', name: 'More', toggle: true },
        ]),
        open: vi.fn(async () => {
          shift = 60_000;
          return true;
        }),
      });
      const findings = await createZoomWalkCheck(deps).run(ctxIn('default', {}, report));
      expect(findings).toEqual([]);
      expect(deps.open).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith('time-budget', { ruleId: reflowTabStopLostRule.id });
      expect(report).toHaveBeenCalledWith('time-budget', { ruleId: textResizeTabStopLostRule.id });
    } finally {
      clock.mockRestore();
    }
  });

  it('reports nothing, and the rule incomplete, when a pressed control loads another page', async () => {
    const report = vi.fn();
    const narrow = walkOf([stop('#home', 'Home'), stop('#menu', 'Menu', { role: 'button' })]);
    const deps = depsWith({
      walks: [base, narrow, base],
      toggles: vi.fn(async () => [{ selector: '#menu', name: 'Menu', toggle: true }]),
      open: vi.fn(async () => false),
    });
    expect(await createZoomWalkCheck(deps).run(ctxIn('default', {}, report))).toEqual([]);
    expect(deps.reachable).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('incomplete', { ruleId: reflowTabStopLostRule.id });
    // The page is loaded again before the next layout.
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });
  describe('timing lines for the benchmark (#507)', () => {
    it('logs the pre-check, the walk at the scan viewport and each zoom layout', async () => {
      const log = silentLog();
      const deps = depsWith();
      const step = createZoomWalkCheck(deps);
      const ctx = ctxIn('default', { log });
      expect(await step.worthRunning(ctx)).toBe(true);
      await step.run(ctx);
      const lines = timingsOf(log);
      expect(lines.map((l) => l['part'])).toEqual(['precheck', 'scan', 'reflow', 'text-size']);
      for (const line of lines) {
        expect(isTabWalkTiming(TAB_WALK_TIMING, line)).toBe(true);
        expect(line).toMatchObject({
          url: 'https://a.test/',
          viewport: 'desktop',
          state: 'default',
        });
        expect(line['ms']).toBeGreaterThanOrEqual(0);
      }
      expect(lines[0]).toMatchObject({ ran: true });
      expect(lines[1]).toMatchObject({ stops: 2, end: 'wrapped' });
      expect(lines[2]).toMatchObject({ stops: 1, end: 'wrapped' });
      expect(lines[2]?.['walkMs']).toBeLessThanOrEqual(lines[2]?.['ms'] as number);
    });

    it('logs a pre-check that skips the page, and no walks', async () => {
      const log = silentLog();
      const deps = depsWith({ precheck: vi.fn(async () => false) });
      expect(await createZoomWalkCheck(deps).worthRunning(ctxIn('default', { log }))).toBe(false);
      expect(timingsOf(log)).toEqual([expect.objectContaining({ part: 'precheck', ran: false })]);
    });

    it('logs a capped walk with its end, and layouts it skipped with the reason', async () => {
      const log = silentLog();
      const capped = walkOf([stop('#home', 'Home'), stop('#help', 'Help')], 'max');
      const deps = depsWith({
        walks: [capped, capped],
        inMode: vi.fn(async (_ctx, mode, fn) => (mode === 'text-size' ? undefined : fn())),
      });
      await createZoomWalkCheck(deps).run(ctxIn('default', { log }));
      const lines = timingsOf(log);
      expect(lines.map((l) => [l['part'], l['end'] ?? l['skipped']])).toEqual([
        ['scan', 'max'],
        ['reflow', 'max'],
        ['text-size', 'no-layout'],
      ]);
    });

    it('logs layouts it has no time for as skipped', async () => {
      const log = silentLog();
      const ctx = ctxIn('default', { config: { timeoutMs: 1_000 }, log });
      await createZoomWalkCheck(depsWith()).run(ctx);
      expect(timingsOf(log).map((l) => [l['part'], l['skipped']])).toEqual([
        ['scan', undefined],
        ['reflow', 'time-budget'],
        ['text-size', 'time-budget'],
      ]);
    });

    it('reads only well-formed timing lines', () => {
      const line = { url: 'u', viewport: 'desktop', state: 'default', part: 'reflow', ms: 12 };
      expect(isTabWalkTiming(TAB_WALK_TIMING, line)).toBe(true);
      expect(isTabWalkTiming('other message', line)).toBe(false);
      expect(isTabWalkTiming(TAB_WALK_TIMING, undefined)).toBe(false);
      expect(isTabWalkTiming(TAB_WALK_TIMING, { ...line, part: 'zoom' })).toBe(false);
      expect(isTabWalkTiming(TAB_WALK_TIMING, { ...line, ms: Number.NaN })).toBe(false);
      expect(isTabWalkTiming(TAB_WALK_TIMING, { ...line, ms: '12' })).toBe(false);
    });
  });

  describe('on a recorded flow step (ADR 0035, Amendment 2)', () => {
    const flowCtx = (report = vi.fn()): PageContext =>
      ({
        ...ctxIn('shop/basket', {}, report),
        stateMeta: { kind: 'flow' },
        flowStep: true,
      }) as unknown as PageContext;

    it('runs at the flow step as the page’s own state', async () => {
      const deps = depsWith();
      const step = createZoomWalkCheck(deps);
      expect(step.runsOnFlowSteps).toBe(true);
      expect(step.flowName).toBe('tab-walk-zoom');
      expect(step.ruleIds).toEqual([reflowTabStopLostRule.id, textResizeTabStopLostRule.id]);
      expect(await step.worthRunning(flowCtx())).toBe(true);
      expect(await step.run(flowCtx())).toHaveLength(1);
    });

    it('never presses a commit-like control, and reports the rule incomplete instead', async () => {
      const report = vi.fn();
      const narrow = walkOf([
        stop('#home', 'Home'),
        stop('#order', 'Place order', { role: 'button' }),
      ]);
      const deps = depsWith({
        walks: [base, narrow, base],
        toggles: vi.fn(async () => [{ selector: '#order', name: 'Place order', toggle: true }]),
      });
      expect(await createZoomWalkCheck(deps).run(flowCtx(report))).toEqual([]);
      expect(deps.open).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledWith('incomplete', { ruleId: reflowTabStopLostRule.id });
    });

    it('reports a layout cap when no replay is left to reset the page', async () => {
      const report = vi.fn();
      const narrow = walkOf([stop('#home', 'Home'), stop('#menu', 'Menu', { role: 'button' })]);
      const deps = depsWith({
        walks: [base, narrow, base],
        toggles: vi.fn(async () => [{ selector: '#menu', name: 'Menu', toggle: true }]),
        reachable: vi.fn(async () => new Set(['#help'])),
        reload: vi.fn(async () => false),
      });
      expect(await createZoomWalkCheck(deps).run(flowCtx(report))).toEqual([]);
      expect(deps.reload).toHaveBeenCalledTimes(1);
      expect(deps.walk).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenCalledWith('cap', { ruleId: textResizeTabStopLostRule.id });
    });
  });

  it('keeps every toggle off a flow page, and drops commit-like ones on it', () => {
    const facts = [
      { selector: '#menu', name: 'Menu', toggle: true },
      { selector: '#pay', name: 'Pay now', toggle: true },
    ];
    expect(pressableToggles(facts, undefined)).toHaveLength(2);
    expect(pressableToggles(facts, true).map((f) => f.selector)).toEqual(['#menu']);
  });

  it('drops nameless toggles and buttons that would submit their form on a flow page', () => {
    const facts = [
      { selector: '#menu', name: 'Menu', toggle: true },
      { selector: '#icon', name: '', toggle: true },
      { selector: '#more', name: 'More filters', toggle: true, submitsForm: true },
    ];
    expect(pressableToggles(facts, true).map((f) => f.selector)).toEqual(['#menu']);
    expect(pressableToggles(facts, false)).toHaveLength(3);
  });
});
