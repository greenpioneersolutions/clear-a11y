import type { Engine } from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  applyMenuReplays,
  isMenuKind,
  isMenuLike,
  isReflowMenuCandidate,
  LISTED_MAX,
  MAX_MENU_STATES,
  menuVerdict,
  missingItems,
  pageMissing,
  RAISED_CONFIDENCE,
  reflowMenuBudgetMs,
  reflowMenuCheckEnabled,
  reflowMenuPass,
  REFLOW_MENU_MAX_MS,
  type MenuReplay,
  type MenuStateView,
  type MissingItem,
  type ReflowMenuDeps,
} from './reflow-menu.js';

const URL_ = 'https://shop.test/';

const GIFT: MissingItem = {
  selector: '#quick-links > a:nth-of-type(1)',
  kind: 'link',
  name: 'Gift cards',
  href: 'https://shop.test/gift-cards.html',
};
const HELP: MissingItem = {
  selector: '#quick-links > a:nth-of-type(2)',
  kind: 'link',
  name: 'Help and returns',
  href: 'https://shop.test/help.html',
};

const lost = (
  items: readonly unknown[] = [GIFT, HELP],
  over: Partial<Pick<Finding, 'tier' | 'ruleId'>> & { state?: string; viewport?: string } = {},
): Finding =>
  createFinding({
    ruleId: over.ruleId ?? 'visual/reflow-content-lost',
    wcag: ['1.4.10'],
    tier: over.tier ?? 'needs-review',
    confidence: 0.5,
    engine: 'engine-visual',
    page: { url: URL_, state: over.state ?? 'default', viewport: over.viewport ?? 'desktop' },
    target: { selector: '#site-header' },
    message: 'At 320 CSS px wide, 2 links and controls in #site-header disappear.',
    question:
      'At 320 CSS px wide, can people still reach "Gift cards", "Help and returns" some other way?',
    evidence: { data: { viewport: '320x256', reason: 'nothing-new', opened: [], missing: items } },
  });

const replay = (over: Partial<MenuReplay> = {}): MenuReplay => ({
  state: 'menu:open#site-menu',
  label: 'Menu opened by click on "Menu"',
  triggerName: 'Menu',
  kind: 'menu',
  opened: true,
  shown: [],
  ...over,
});

describe('missingItems', () => {
  it('reads the items engine-visual lists, skipping malformed entries', () => {
    const f = lost([
      GIFT,
      { selector: '', kind: 'link' },
      'junk',
      { selector: '#q', kind: 'x' },
      HELP,
    ]);
    expect(missingItems(f)).toEqual([GIFT, HELP]);
  });

  it('keeps items without a name or a link target', () => {
    const f = lost([{ selector: '#b', kind: 'button' }]);
    expect(missingItems(f)).toEqual([{ selector: '#b', kind: 'button', name: '' }]);
  });

  it('returns nothing when the evidence has no list', () => {
    const f = { ...lost(), evidence: { data: { missing: 'none' } } };
    expect(missingItems(f)).toEqual([]);
  });
});

describe('isReflowMenuCandidate', () => {
  it("takes visual's lost-content questions in the page's own state", () => {
    expect(isReflowMenuCandidate(lost())).toBe(true);
  });

  it('leaves likely findings, other rules, other states and empty lists alone', () => {
    expect(isReflowMenuCandidate(lost(undefined, { tier: 'likely' }))).toBe(false);
    expect(isReflowMenuCandidate(lost(undefined, { ruleId: 'visual/reflow-clipped' }))).toBe(false);
    expect(isReflowMenuCandidate(lost(undefined, { state: 'menu:open#x' }))).toBe(false);
    expect(isReflowMenuCandidate(lost([]))).toBe(false);
  });
});

describe('isMenuKind and isMenuLike', () => {
  it('replays menus, dialogs, disclosures and popovers only', () => {
    for (const k of ['menu', 'dialog', 'disclosure', 'popover']) expect(isMenuKind(k)).toBe(true);
    for (const k of ['accordion', 'tab', 'tooltip', 'form-invalid', 'language'])
      expect(isMenuKind(k)).toBe(false);
  });

  it('counts a menu state, or a drawer or disclosure whose trigger is named like a menu', () => {
    expect(isMenuLike({ kind: 'menu', triggerName: '' })).toBe(true);
    expect(isMenuLike({ kind: 'dialog', triggerName: 'Open menu' })).toBe(true);
    expect(isMenuLike({ kind: 'disclosure', triggerName: 'Toggle navigation' })).toBe(true);
    expect(isMenuLike({ kind: 'popover', triggerName: 'More' })).toBe(true);
    expect(isMenuLike({ kind: 'disclosure', triggerName: '☰' })).toBe(true);
  });

  it("doesn't count an unrelated disclosure or dialog", () => {
    expect(isMenuLike({ kind: 'disclosure', triggerName: 'Shipping details' })).toBe(false);
    expect(isMenuLike({ kind: 'dialog', triggerName: 'Sign up for news' })).toBe(false);
    expect(isMenuLike({ kind: 'accordion', triggerName: 'Menu' })).toBe(false);
    // "menus" and "moreover" are not the words.
    expect(isMenuLike({ kind: 'disclosure', triggerName: 'Lunch menus' })).toBe(false);
  });

  it('handles a long adversarial trigger name quickly', () => {
    const name = `${'menu'.repeat(20_000)}x${' '.repeat(50_000)}!`;
    const start = Date.now();
    isMenuLike({ kind: 'disclosure', triggerName: name });
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe('menuVerdict', () => {
  it('is reachable when every item shows in an opened state', () => {
    const v = menuVerdict([GIFT, HELP], [replay({ shown: [GIFT.selector, HELP.selector] })]);
    expect(v).toEqual({ kind: 'reachable', via: ['Menu opened by click on "Menu"'] });
  });

  it('adds up items shown by different states', () => {
    const v = menuVerdict(
      [GIFT, HELP],
      [
        replay({ shown: [GIFT.selector] }),
        replay({
          state: 'disclosure#more',
          label: 'More',
          kind: 'disclosure',
          shown: [HELP.selector],
        }),
      ],
    );
    expect(v?.kind).toBe('reachable');
  });

  it('is still missing when a menu opened and items stay hidden', () => {
    const v = menuVerdict([GIFT, HELP], [replay({ shown: [GIFT.selector] })]);
    expect(v).toEqual({
      kind: 'still-missing',
      missing: [HELP],
      opened: ['Menu opened by click on "Menu"'],
    });
  });

  it('says nothing when no state opened', () => {
    expect(menuVerdict([GIFT], [replay({ opened: false })])).toBeUndefined();
    expect(menuVerdict([GIFT], [])).toBeUndefined();
  });

  it('says nothing when only states that are not menus opened and items stay hidden', () => {
    const faq = replay({ kind: 'disclosure', triggerName: 'Delivery times', label: 'FAQ' });
    expect(menuVerdict([GIFT], [faq])).toBeUndefined();
  });

  it('settles through any opened state that shows the items, menu or not', () => {
    const more = replay({
      kind: 'disclosure',
      triggerName: 'Delivery times',
      shown: [GIFT.selector],
    });
    expect(menuVerdict([GIFT], [more])?.kind).toBe('reachable');
  });

  it("doesn't settle a list as long as engine-visual's cap: items may be left out", () => {
    const many = Array.from({ length: LISTED_MAX }, (_, i) => ({
      selector: `#l${i}`,
      kind: 'link' as const,
      name: `Link ${i}`,
    }));
    expect(menuVerdict(many, [replay({ shown: many.map((m) => m.selector) })])).toBeUndefined();
  });

  it("doesn't raise when not every state was replayed", () => {
    expect(menuVerdict([GIFT], [replay()], false)).toBeUndefined();
    // But a complete set of shown items still settles.
    expect(menuVerdict([GIFT], [replay({ shown: [GIFT.selector] })], false)?.kind).toBe(
      'reachable',
    );
  });
});

describe('applyMenuReplays', () => {
  it('drops a settled question and returns it with a runner pass record', () => {
    const f = lost();
    const other = lost(undefined, { ruleId: 'visual/reflow-clipped' });
    const r = applyMenuReplays([other, f], () => ({
      replays: [replay({ shown: [GIFT.selector, HELP.selector] })],
      complete: true,
    }));
    expect(r.findings).toEqual([other]);
    expect(r.resolved).toHaveLength(1);
    expect(r.resolved[0]?.finding).toBe(f);
    expect(r.resolved[0]?.resolvedBy).toMatchObject({
      ruleId: 'visual/reflow-content-lost',
      wcag: ['1.4.10'],
      engine: 'runner',
      page: f.page,
      selector: '#site-header',
      evidence: {
        data: {
          mechanism: 'menu-replay',
          layout: '320x256',
          opened: ['Menu opened by click on "Menu"'],
          items: [GIFT.selector, HELP.selector],
        },
      },
    });
  });

  it('raises a question to likely when the menu leaves items out, keeping engine-visual', () => {
    const f = lost();
    const r = applyMenuReplays([f], () => ({ replays: [replay()], complete: true }));
    expect(r.resolved).toEqual([]);
    const [raised] = r.findings;
    expect(raised?.tier).toBe('likely');
    expect(raised?.engine).toBe('engine-visual');
    expect(raised?.id).toBe(f.id);
    expect(raised?.question).toBeUndefined();
    expect(raised?.confidence).toBe(RAISED_CONFIDENCE);
    expect(raised?.message).toContain('"Gift cards", "Help and returns" aren\'t in it.');
    expect(raised?.evidence.data).toMatchObject({
      missing: [GIFT, HELP],
      menuReplay: {
        layout: '320x256',
        opened: ['Menu opened by click on "Menu"'],
        stillMissing: [GIFT.selector, HELP.selector],
      },
    });
  });

  it('keeps findings of page views without replays', () => {
    const f = lost();
    expect(applyMenuReplays([f], () => undefined)).toEqual({ findings: [f], resolved: [] });
  });

  it('never touches a likely finding', () => {
    const f = lost(undefined, { tier: 'likely' });
    const r = applyMenuReplays([f], () => ({
      replays: [replay({ shown: [GIFT.selector, HELP.selector] })],
      complete: true,
    }));
    expect(r).toEqual({ findings: [f], resolved: [] });
  });
});

describe('pageMissing', () => {
  it('lists each selector once across the findings of a page view', () => {
    expect(pageMissing([lost([GIFT]), lost([GIFT, HELP])])).toEqual([GIFT, HELP]);
  });
});

describe('reflowMenuBudgetMs', () => {
  it('takes half the page timeout, at most the cap', () => {
    expect(reflowMenuBudgetMs(20_000)).toBe(10_000);
    expect(reflowMenuBudgetMs(600_000)).toBe(REFLOW_MENU_MAX_MS);
  });
});

describe('reflowMenuPass', () => {
  const states: MenuStateView[] = [
    { id: 'menu:open#site-menu', kind: 'menu', label: 'Menu opened by click on "Menu"' },
    { id: 'tab#reviews', kind: 'tab', label: 'Tab panel' },
  ];

  const deps = (shown: string[], found = states) => {
    const calls = { discover: 0, replay: [] as string[] };
    const d: ReflowMenuDeps = {
      async discover() {
        calls.discover++;
        return found;
      },
      async replay(_url, _viewport, state) {
        calls.replay.push(state.id);
        return replay({ state: state.id, label: state.label, kind: state.kind, shown });
      },
    };
    return { d, calls };
  };

  it('discovers once per page view and replays only menu-like kinds', async () => {
    const { d, calls } = deps([GIFT.selector, HELP.selector]);
    const r = await reflowMenuPass([lost(), lost([GIFT])], d, { timeoutMs: 30_000 });
    expect(calls.discover).toBe(1);
    expect(calls.replay).toEqual(['menu:open#site-menu']);
    expect(r.findings).toEqual([]);
    expect(r.resolved).toHaveLength(2);
  });

  it(`replays at most ${MAX_MENU_STATES} states`, async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: `menu#${i}`,
      kind: 'menu',
      label: `Menu ${i}`,
    }));
    const { d, calls } = deps([], many);
    const f = lost();
    const r = await reflowMenuPass([f], d, { timeoutMs: 30_000 });
    expect(calls.replay).toHaveLength(MAX_MENU_STATES);
    // A menu left unopened may hold the items: the question stays.
    expect(r).toEqual({ findings: [f], resolved: [] });
  });

  it('raises the question when every menu found was opened and the items stay hidden', async () => {
    const { d } = deps([]);
    const r = await reflowMenuPass([lost()], d, { timeoutMs: 30_000 });
    expect(r.findings.map((f) => f.tier)).toEqual(['likely']);
  });

  it('skips the browser when there is nothing to settle', async () => {
    const { d, calls } = deps([]);
    const f = lost(undefined, { tier: 'likely' });
    expect(await reflowMenuPass([f], d, { timeoutMs: 30_000 })).toEqual({
      findings: [f],
      resolved: [],
    });
    expect(calls.discover).toBe(0);
  });

  it('keeps the finding when no menu is found at 320 px', async () => {
    const { d } = deps([], [{ id: 'tab#x', kind: 'tab', label: 'Tab' }]);
    const f = lost();
    expect(await reflowMenuPass([f], d, { timeoutMs: 30_000 })).toEqual({
      findings: [f],
      resolved: [],
    });
  });

  it('keeps the finding when discovery fails', async () => {
    const f = lost();
    const failing: ReflowMenuDeps = {
      discover: () => Promise.reject(new Error('page crashed')),
      replay: () => Promise.reject(new Error('not reached')),
    };
    expect(await reflowMenuPass([f], failing, { timeoutMs: 30_000 })).toEqual({
      findings: [f],
      resolved: [],
    });
  });
});

describe('reflowMenuCheckEnabled', () => {
  const engine = (name: string) => ({ name, run: async () => [] }) as Engine;
  it('needs engine-visual and state discovery', () => {
    expect(reflowMenuCheckEnabled([engine('engine-visual')], true)).toBe(true);
    expect(reflowMenuCheckEnabled([engine('engine-visual')], false)).toBe(false);
    expect(reflowMenuCheckEnabled([engine('engine-keyboard')], true)).toBe(false);
  });
});
