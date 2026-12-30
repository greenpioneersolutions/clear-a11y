import type { PageContext } from '@clear-a11y/browser';
import type { NavigationJump, NavigationJumps } from '@clear-a11y/engine-at/screen-reader-nav';
import type { LeadingBlockView } from '@clear-a11y/engine-keyboard';
import {
  bypassNavigationCheckEnabled,
  bypassNavigationVerdict,
  createBypassNavigationCheck,
  firstDefaultView,
  jumpsSentence,
  menuHeadingFinding,
  navigationPassData,
  needsNavigationCheck,
  reachesContent,
  BYPASS_NAVIGATION_RULE,
  type BlockHeadingFacts,
  type BypassNavigationDeps,
  type LandingFacts,
} from './bypass-navigation.js';

const DESKTOP = { name: 'desktop', width: 1280, height: 800 };
const MOBILE = { name: 'mobile', width: 390, height: 844 };

const block = (over: Partial<LeadingBlockView> = {}): LeadingBlockView => ({
  stops: ['#logo', '#a', '#b', '#c', '#d', '#e', '#f', '#g'],
  open: false,
  container: '#site-header',
  skipControl: false,
  contentFirst: false,
  mainAfterBlock: false,
  headingAfterStart: true,
  ...over,
});

const jump = (
  command: NavigationJump['command'],
  press: number,
  selector: string,
  phrase = selector,
): NavigationJump => ({ command, press, phrase, selector });

const landing = (selector: string, over: Partial<LandingFacts> = {}): LandingFacts => ({
  selector,
  found: true,
  pastBlock: true,
  inChrome: false,
  expectedKind: true,
  hasText: true,
  ...over,
});

/** The menu's "Shop by category" heading, inside the header. */
const MENU_H = landing('#site-nav > h2', { pastBlock: false, inChrome: true });

const facts = (over: Partial<BlockHeadingFacts> = {}): BlockHeadingFacts => ({
  menuBounded: true,
  headingsPastBlock: 0,
  menuHeadings: ['Shop by category'],
  landings: [MENU_H],
  ...over,
});

const menuOnly: NavigationJumps = {
  headings: [jump('heading', 1, '#site-nav > h2', 'heading, Shop by category, level 2')],
  main: null,
};

describe('needsNavigationCheck', () => {
  it('runs for a block of five or more stops held back only by a heading after its start', () => {
    expect(needsNavigationCheck(block())).toBe(true);
  });

  it('leaves alone what engine-keyboard settles or asks about itself', () => {
    expect(needsNavigationCheck(block({ stops: ['#a', '#b', '#c', '#d'] }))).toBe(false);
    expect(needsNavigationCheck(block({ skipControl: true }))).toBe(false);
    expect(needsNavigationCheck(block({ contentFirst: true }))).toBe(false);
    expect(needsNavigationCheck(block({ mainAfterBlock: true }))).toBe(false);
    // No heading after the block's start: keyboard already asks skip-link-missing.
    expect(needsNavigationCheck(block({ headingAfterStart: false }))).toBe(false);
  });
});

describe('reachesContent', () => {
  const j = jump('heading', 2, '#new');
  it('takes a landing past the block, outside page chrome, of the right kind, with text', () => {
    expect(reachesContent(j, landing('#new'))).toBe(true);
  });

  it('refuses anything less', () => {
    expect(reachesContent(j, undefined)).toBe(false);
    expect(reachesContent(j, landing('#new', { found: false }))).toBe(false);
    expect(reachesContent(j, landing('#new', { pastBlock: false }))).toBe(false);
    expect(reachesContent(j, landing('#new', { inChrome: true }))).toBe(false);
    expect(reachesContent(j, landing('#new', { expectedKind: false }))).toBe(false);
    expect(reachesContent(j, landing('#new', { hasText: false }))).toBe(false);
    const { selector: _s, ...noSelector } = j;
    expect(reachesContent(noSelector, landing('#new'))).toBe(false);
  });
});

describe('bypassNavigationVerdict', () => {
  it('passes when the second "next heading" lands at the start of the content', () => {
    const jumps: NavigationJumps = {
      headings: [
        ...menuOnly.headings,
        jump('heading', 2, '#new', 'heading, New this week, level 1'),
      ],
      main: null,
    };
    const v = bypassNavigationVerdict({
      block: block(),
      jumps,
      facts: facts({ headingsPastBlock: 1, landings: [MENU_H, landing('#new')] }),
    });
    expect(v).toMatchObject({ kind: 'pass', mechanism: 'heading-navigation', jump: { press: 2 } });
  });

  it('passes on "next main landmark" when no heading press gets past the block', () => {
    const jumps: NavigationJumps = { ...menuOnly, main: jump('main', 1, '#content') };
    const v = bypassNavigationVerdict({
      block: block(),
      jumps,
      facts: facts({ headingsPastBlock: 0, landings: [MENU_H, landing('#content')] }),
    });
    expect(v).toMatchObject({ kind: 'pass', mechanism: 'main-navigation' });
  });

  it('does not pass on a main landmark that holds the menu', () => {
    const jumps: NavigationJumps = { ...menuOnly, main: jump('main', 1, 'main') };
    const v = bypassNavigationVerdict({
      block: block(),
      jumps,
      facts: facts({ landings: [MENU_H, landing('main', { pastBlock: false })] }),
    });
    expect(v).toEqual({ kind: 'ask' });
  });

  it('asks when the only heading after the block start is in the menu (stricter check)', () => {
    expect(bypassNavigationVerdict({ block: block(), jumps: menuOnly, facts: facts() })).toEqual({
      kind: 'ask',
    });
    // The screen reader couldn't run: the page facts still show it.
    expect(bypassNavigationVerdict({ block: block(), jumps: null, facts: facts() })).toEqual({
      kind: 'ask',
    });
  });

  it('says nothing when a heading past the menu takes more than two presses', () => {
    const jumps: NavigationJumps = {
      headings: [jump('heading', 1, '#h-a'), jump('heading', 2, '#h-b')],
      main: null,
    };
    const v = bypassNavigationVerdict({
      block: block(),
      jumps,
      facts: facts({
        headingsPastBlock: 1,
        menuHeadings: ['Shoes', 'Clothing'],
        landings: [
          landing('#h-a', { pastBlock: false, inChrome: true }),
          landing('#h-b', { pastBlock: false, inChrome: true }),
        ],
      }),
    });
    expect(v).toEqual({ kind: 'none' });
  });

  it('never asks without a navigation container to tell the menu by, or a heading in it', () => {
    expect(
      bypassNavigationVerdict({
        block: block(),
        jumps: menuOnly,
        facts: facts({ menuBounded: false }),
      }),
    ).toEqual({ kind: 'none' });
    expect(
      bypassNavigationVerdict({
        block: block(),
        jumps: menuOnly,
        facts: facts({ menuHeadings: [] }),
      }),
    ).toEqual({ kind: 'none' });
  });

  it('says nothing about a block whose end the walk did not see and that has no container', () => {
    const jumps: NavigationJumps = { headings: [jump('heading', 1, '#late')], main: null };
    const v = bypassNavigationVerdict({
      block: block({ open: true }),
      jumps,
      facts: facts({ menuBounded: false, landings: [landing('#late')] }),
    });
    expect(v).toEqual({ kind: 'none' });
  });

  it('says nothing when engine-keyboard handles the page', () => {
    const v = bypassNavigationVerdict({
      block: block({ skipControl: true }),
      jumps: menuOnly,
      facts: facts(),
    });
    expect(v).toEqual({ kind: 'none' });
  });
});

describe('navigationPassData', () => {
  it('records the mechanism, the presses and where it landed', () => {
    const data = navigationPassData(
      { kind: 'pass', mechanism: 'heading-navigation', jump: jump('heading', 2, '#new', 'x') },
      block(),
    );
    expect(data).toEqual({
      mechanism: 'heading-navigation',
      presses: 2,
      command: 'heading',
      press: 2,
      phrase: 'x',
      landing: '#new',
      leadingNavStops: 8,
    });
  });
});

describe('jumpsSentence', () => {
  it('says where each command landed', () => {
    expect(jumpsSentence(menuOnly)).toBe(
      '"Next heading" from the top lands on "heading, Shop by category, level 2", and "next main landmark" finds none: neither gets past the menu.',
    );
    expect(jumpsSentence({ headings: [], main: null })).toContain('finds no heading');
    expect(jumpsSentence(null)).toBe('The virtual screen reader could not run on this page.');
  });

  it('clips a long phrase', () => {
    const long = { headings: [jump('heading', 1, '#h', 'x'.repeat(100_000))], main: null };
    expect(jumpsSentence(long).length).toBeLessThan(400);
  });
});

describe('menuHeadingFinding', () => {
  const ctx = { url: 'https://a.test/', state: 'default', viewport: DESKTOP };

  it('asks on the menu, with the runner as engine and the block as evidence', () => {
    const f = menuHeadingFinding(ctx, {
      block: block(),
      container: '#site-header',
      facts: facts(),
      jumps: menuOnly,
      focusPath: [{ index: 0, selector: '#logo', rect: { x: 0, y: 0, width: 10, height: 10 } }],
    });
    expect(f).toMatchObject({
      ruleId: BYPASS_NAVIGATION_RULE,
      wcag: ['2.4.1'],
      tier: 'needs-review',
      engine: 'runner',
      target: { selector: '#site-header' },
      evidence: { data: { leadingNavStops: 8, menuHeadings: ['Shop by category'] } },
    });
    expect(f.message).toContain('"Shop by category"');
    expect(f.message).toContain('Tab 8 times');
    expect(f.question?.endsWith('?')).toBe(true);
    expect(f.evidence.focusPath).toHaveLength(1);
  });
});

describe('firstDefaultView', () => {
  const ctx = (state: string, viewport = DESKTOP) =>
    ({ state, viewport, config: { viewports: [DESKTOP, MOBILE] } }) as unknown as PageContext;
  it('runs in the default state at the first viewport only', () => {
    expect(firstDefaultView(ctx('default'))).toBe(true);
    expect(firstDefaultView(ctx('default', MOBILE))).toBe(false);
    expect(firstDefaultView(ctx('menu-open'))).toBe(false);
  });

  it('runs at a recorded flow step, its page’s own state (ADR 0035, Amendment 2)', () => {
    const flow = (viewport = DESKTOP) =>
      ({
        state: 'shop/basket',
        stateMeta: { kind: 'flow' },
        viewport,
        config: { viewports: [DESKTOP, MOBILE] },
      }) as unknown as PageContext;
    expect(firstDefaultView(flow())).toBe(true);
    expect(firstDefaultView(flow(MOBILE))).toBe(false);
    const opened = {
      state: 'shop/basket>menu:open#nav',
      stateMeta: { kind: 'menu' },
      viewport: DESKTOP,
      config: { viewports: [DESKTOP] },
    } as unknown as PageContext;
    expect(firstDefaultView(opened)).toBe(false);
    const step = createBypassNavigationCheck(
      {} as Parameters<typeof createBypassNavigationCheck>[0],
    );
    expect(step.runsOnFlowSteps).toBe(true);
    expect(step.flowName).toBe('bypass-navigation');
  });
});

describe('createBypassNavigationCheck', () => {
  const ctxWith = (recordPass = vi.fn(), viewport = DESKTOP) =>
    ({
      url: 'https://a.test/',
      state: 'default',
      viewport,
      config: { viewports: [DESKTOP, MOBILE], timeoutMs: 30_000 },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      recordPass,
    }) as unknown as PageContext;

  const deps = (over: Partial<BypassNavigationDeps> = {}): BypassNavigationDeps => ({
    precheck: vi.fn(async () => true),
    readBlock: vi.fn(async () => ({ block: block(), focusPath: [] })),
    jumps: vi.fn(async () => menuOnly),
    facts: vi.fn(async () => facts()),
    documentSelector: vi.fn(async () => 'html'),
    ...over,
  });

  it('records a page-level pass when heading navigation reaches the content', async () => {
    const recordPass = vi.fn();
    const step = createBypassNavigationCheck(
      deps({
        jumps: vi.fn(async () => ({
          headings: [...menuOnly.headings, jump('heading', 2, '#new')],
          main: null,
        })),
        facts: vi.fn(async () =>
          facts({ headingsPastBlock: 1, landings: [MENU_H, landing('#new')] }),
        ),
      }),
    );
    expect(await step.run(ctxWith(recordPass))).toEqual([]);
    expect(recordPass).toHaveBeenCalledWith({
      ruleId: 'keyboard/skip-link-missing',
      wcag: ['2.4.1'],
      selector: 'html',
      evidence: { data: expect.objectContaining({ mechanism: 'heading-navigation', presses: 2 }) },
    });
  });

  it('asks when the only heading is in the menu, even if the screen reader fails', async () => {
    const recordPass = vi.fn();
    const step = createBypassNavigationCheck(
      deps({ jumps: vi.fn(async () => Promise.reject(new Error('no bundle'))) }),
    );
    const found = await step.run(ctxWith(recordPass));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ tier: 'needs-review', engine: 'runner' });
    expect(recordPass).not.toHaveBeenCalled();
  });

  it('presses nothing when engine-keyboard handles the block', async () => {
    const d = deps({
      readBlock: vi.fn(async () => ({ block: block({ mainAfterBlock: true }), focusPath: [] })),
    });
    expect(await createBypassNavigationCheck(d).run(ctxWith())).toEqual([]);
    expect(d.jumps).not.toHaveBeenCalled();
  });

  it('runs only in the default state at the first viewport', async () => {
    const d = deps();
    const step = createBypassNavigationCheck(d);
    expect(await step.worthRunning(ctxWith(vi.fn(), MOBILE))).toBe(false);
    expect(await step.run(ctxWith(vi.fn(), MOBILE))).toEqual([]);
    expect(d.readBlock).not.toHaveBeenCalled();
    expect(await step.worthRunning(ctxWith())).toBe(true);
  });
});

describe('bypassNavigationCheckEnabled', () => {
  it('needs both the keyboard and at engines', () => {
    expect(bypassNavigationCheckEnabled([{ name: 'engine-keyboard' }, { name: 'engine-at' }])).toBe(
      true,
    );
    expect(bypassNavigationCheckEnabled([{ name: 'engine-keyboard' }])).toBe(false);
    expect(bypassNavigationCheckEnabled([{ name: 'engine-at' }])).toBe(false);
  });
});
