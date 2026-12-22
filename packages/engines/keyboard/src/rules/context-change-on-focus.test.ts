import type { Snapshot, TextEntry, VisibleEntry } from '@clear-a11y/browser';
import {
  contextChangeOnFocusRule,
  contextChangeQuestion,
  describeContextChange,
  detectContextChangeOnFocus,
  detectSettledChange,
  focusHandlerCandidates,
  handlerMovesFocus,
  isRearranged,
  isRouteChange,
  lateCandidates,
  measureViewChange,
  MIN_VISIBLE_FOR_REPLACED,
  pickPerTrigger,
  settledKinds,
  viewVerdict,
  type FocusContextChange,
  type FocusPressInput,
  type LateEvent,
  type PressWindow,
  type ViewChange,
} from './context-change-on-focus.js';

const press = (over: Partial<FocusPressInput> = {}): FocusPressInput => ({
  focused: [{ selector: '#email', tiny: false }],
  finalSelector: '#email',
  finalRelated: true,
  navigations: [],
  windowsOpened: [],
  submitted: [],
  modalsOpened: [],
  ...over,
});

describe('keyboard/context-change-on-focus', () => {
  it('has rule metadata', () => {
    expect(contextChangeOnFocusRule.id).toBe('keyboard/context-change-on-focus');
    expect(contextChangeOnFocusRule.wcag).toEqual(['3.2.1']);
  });

  it('detects a new window opened on focus (violation)', () => {
    expect(detectContextChangeOnFocus(press({ windowsOpened: ['privacy.html'] }))).toEqual({
      kind: 'new-window',
      tier: 'violation',
      trigger: '#email',
      detail: 'privacy.html',
    });
  });

  it('detects navigation on focus (violation) and ranks it first', () => {
    const r = detectContextChangeOnFocus(
      press({ navigations: ['http://x/other'], windowsOpened: ['a'], modalsOpened: ['#d'] }),
    );
    expect(r).toMatchObject({ kind: 'navigation', tier: 'violation', detail: 'http://x/other' });
  });

  it('detects a submitted form and an opened modal (likely)', () => {
    expect(detectContextChangeOnFocus(press({ submitted: ['#f'] }))).toMatchObject({
      kind: 'form-submit',
      tier: 'likely',
    });
    expect(detectContextChangeOnFocus(press({ modalsOpened: ['#promo'] }))).toMatchObject({
      kind: 'modal-opened',
      tier: 'likely',
      detail: '#promo',
    });
  });

  it('leaves focus removed on focus (F55) to keyboard/focus-removed', () => {
    expect(detectContextChangeOnFocus(press({ finalSelector: null }))).toBeNull();
    // A navigation started by the same handler is still a change of context.
    expect(
      detectContextChangeOnFocus(press({ finalSelector: null, navigations: ['http://x/a'] })),
    ).toMatchObject({ kind: 'navigation' });
  });

  it('detects focus moved elsewhere by a focus handler', () => {
    expect(
      detectContextChangeOnFocus(
        press({
          focused: [
            { selector: '#email', tiny: false },
            { selector: '#submit', tiny: false },
          ],
          finalSelector: '#submit',
          finalRelated: false,
        }),
      ),
    ).toMatchObject({ kind: 'focus-moved', trigger: '#email', detail: '#submit' });
  });

  it('does not flag the correct pattern: focus just lands on the element', () => {
    expect(detectContextChangeOnFocus(press())).toBeNull();
  });

  it('does not flag focus delegated into a descendant (composite widgets)', () => {
    expect(
      detectContextChangeOnFocus(
        press({
          focused: [
            { selector: '#grid', tiny: false },
            { selector: '#cell-1', tiny: false },
          ],
          finalSelector: '#cell-1',
          finalRelated: true,
        }),
      ),
    ).toBeNull();
  });

  it('does not flag a focus trap pulling focus back into a modal that was already open', () => {
    expect(
      detectContextChangeOnFocus(
        press({
          focused: [
            { selector: '#behind', tiny: false },
            { selector: '#dialog-first', tiny: false },
          ],
          finalSelector: '#dialog-first',
          finalRelated: false,
          finalHeldByModal: true,
        }),
      ),
    ).toBeNull();
  });

  it('does not flag hidden focus-trap sentinels or presses where nothing got focus', () => {
    expect(
      detectContextChangeOnFocus(
        press({
          focused: [
            { selector: '#sentinel-end', tiny: true },
            { selector: '#dialog-first', tiny: false },
          ],
          finalSelector: '#dialog-first',
          finalRelated: false,
        }),
      ),
    ).toBeNull();
    expect(detectContextChangeOnFocus(press({ focused: [], finalSelector: null }))).toBeNull();
  });

  it('describes each kind in a sentence', () => {
    const r = detectContextChangeOnFocus(press({ windowsOpened: ['privacy.html'] }));
    expect(describeContextChange(r as FocusContextChange, '"Email"')).toMatch(
      /opens a new window \(privacy.html\)/,
    );
  });

  it('describes a route change in a sentence', () => {
    expect(
      describeContextChange(
        { kind: 'route-change', tier: 'likely', trigger: '#reports', detail: 'http://x/reports' },
        '"Reports"',
      ),
    ).toMatch(/moves the page to another address \(http:\/\/x\/reports\) through the history API/);
  });

  it('never reports a route change from the press alone (it is confirmed after the walk)', () => {
    expect(
      detectContextChangeOnFocus(
        press({ routeChanges: [{ from: 'http://x/a', to: 'http://x/b', via: 'push' }] }),
      ),
    ).toBeNull();
  });
});

describe('isRouteChange', () => {
  const route = (from: string, to: string, via: 'push' | 'replace' | 'traverse' | 'reload') =>
    isRouteChange({ from, to, via });

  it('counts a pushState or Back/Forward that changes the path or the query', () => {
    expect(route('http://x/app/overview', 'http://x/app/reports', 'push')).toBe(true);
    expect(route('http://x/app?view=a', 'http://x/app?view=b', 'push')).toBe(true);
    expect(route('http://x/app/reports', 'http://x/app/overview', 'traverse')).toBe(true);
  });

  it('ignores hash-only changes, reloads and unparsable or cross-origin URLs', () => {
    expect(route('http://x/app', 'http://x/app#reports', 'push')).toBe(false);
    expect(route('http://x/app#a', 'http://x/app#b', 'traverse')).toBe(false);
    expect(route('http://x/app', 'http://x/app/other', 'reload')).toBe(false);
    expect(route('not a url', 'http://x/app', 'push')).toBe(false);
    expect(route('http://x/app', 'http://y/app', 'push')).toBe(false);
  });

  it('counts a replaceState only when the path changed (filters and scroll positions in the query)', () => {
    expect(route('http://x/list?page=1', 'http://x/list?page=2', 'replace')).toBe(false);
    expect(route('http://x/app/overview', 'http://x/app/reports', 'replace')).toBe(true);
  });

  it('handles a long adversarial URL quickly', () => {
    const long = `http://x/${'a/'.repeat(20_000)}?${'q=1&'.repeat(20_000)}`;
    const started = Date.now();
    expect(route(long, `${long}x`, 'push')).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('lateCandidates', () => {
  const p = (trigger: string, pressAt: number, extra: Partial<PressWindow> = {}): PressWindow => ({
    trigger,
    pressAt,
    ...extra,
  });
  const e = (at: number, kind: LateEvent['kind'] = 'new-window', windowMs = 300): LateEvent => ({
    kind,
    at,
    windowMs,
  });

  it('names the press a late change followed, within the settle window', () => {
    expect(lateCandidates([p('#a', 0), p('#b', 1_000)], [e(1_250)])).toEqual(['#b']);
  });

  it('names every press that could have caused it when presses came close together', () => {
    expect(lateCandidates([p('#a', 0), p('#b', 100), p('#c', 2_000)], [e(250)])).toEqual([
      '#a',
      '#b',
    ]);
  });

  it('ignores changes long after any press (a page timer, not focus)', () => {
    expect(lateCandidates([p('#a', 0), p('#b', 1_000)], [e(5_000)])).toEqual([]);
  });

  it('gives focus moved on a timer its own window (#397)', () => {
    expect(lateCandidates([p('#size', 0)], [e(450, 'focus-moved', 500)])).toEqual(['#size']);
    expect(lateCandidates([p('#size', 0)], [e(650, 'focus-moved', 500)])).toEqual([]);
  });

  it('gives popups their longer window', () => {
    expect(lateCandidates([p('#a', 0)], [e(700, 'new-window', 800)])).toEqual(['#a']);
    expect(lateCandidates([p('#a', 0)], [e(700)])).toEqual([]);
  });

  it('always confirms presses that changed the route, once each', () => {
    expect(
      lateCandidates(
        [p('#a', 0, { routeChanged: true }), p('#a', 500, { routeChanged: true })],
        [],
      ),
    ).toEqual(['#a']);
  });
});

describe('detectSettledChange', () => {
  const confirmed = (over: Partial<FocusPressInput> = {}): FocusPressInput =>
    press({ focused: [{ selector: '#help', tiny: false }], finalSelector: '#help', ...over });

  it('reports a window opened on a timer after focus as a confirmed violation', () => {
    expect(detectSettledChange(confirmed({ windowsOpened: ['help.html'] }), '#help')).toEqual({
      kind: 'new-window',
      tier: 'violation',
      trigger: '#help',
      detail: 'help.html',
      confirmed: true,
    });
  });

  it('reports a late navigation as a violation and a route change as likely', () => {
    expect(
      detectSettledChange(confirmed({ navigations: ['http://x/next'] }), '#help'),
    ).toMatchObject({ kind: 'navigation', tier: 'violation' });
    expect(
      detectSettledChange(
        confirmed({
          routeChanges: [{ from: 'http://x/app', to: 'http://x/app/help', via: 'push' }],
        }),
        '#help',
      ),
    ).toMatchObject({ kind: 'route-change', tier: 'likely', detail: 'http://x/app/help' });
  });

  it('leaves out what the page also did with nothing newly focused (its own timers)', () => {
    const background = settledKinds(
      press({
        focused: [],
        finalSelector: null,
        routeChanges: [{ from: 'http://x/a?s=1', to: 'http://x/a?s=2', via: 'push' }],
      }),
    );
    expect(background).toEqual(new Set(['route-change']));
    expect(
      detectSettledChange(
        confirmed({
          routeChanges: [{ from: 'http://x/a?s=2', to: 'http://x/a?s=3', via: 'push' }],
        }),
        '#help',
        background,
      ),
    ).toBeNull();
  });

  it('needs the confirmed element to be the one that took focus', () => {
    expect(detectSettledChange(confirmed({ windowsOpened: ['a'] }), '#other')).toBeNull();
  });

  it('ignores hash-only route changes and modals (read in the walk only)', () => {
    expect(
      detectSettledChange(
        confirmed({
          routeChanges: [{ from: 'http://x/a', to: 'http://x/a#b', via: 'push' }],
          modalsOpened: ['#d'],
        }),
        '#help',
      ),
    ).toBeNull();
  });

  it('reports focus a handler moves away on a timer as a confirmed likely change (#397)', () => {
    expect(
      detectSettledChange(
        confirmed({
          focused: [
            { selector: '#size', tiny: false },
            { selector: '#quantity', tiny: false },
          ],
          finalSelector: '#quantity',
          finalRelated: false,
        }),
        '#size',
      ),
    ).toEqual({
      kind: 'focus-moved',
      tier: 'likely',
      trigger: '#size',
      detail: '#quantity',
      confirmed: true,
    });
  });

  it('stays quiet when focus stays, is delegated inside, is removed or is held by a modal', () => {
    const at = (over: Partial<FocusPressInput>) =>
      detectSettledChange(
        confirmed({ focused: [{ selector: '#size', tiny: false }], ...over }),
        '#size',
      );
    // A hint appearing or a combobox opening its popup: focus stays on the field.
    expect(at({ finalSelector: '#size', finalRelated: true })).toBeNull();
    expect(at({ finalSelector: '#size-option-1', finalRelated: true })).toBeNull();
    expect(at({ finalSelector: null, finalRelated: false })).toBeNull();
    expect(
      at({ finalSelector: '#dialog-first', finalRelated: false, finalHeldByModal: true }),
    ).toBeNull();
  });

  it('leaves focus moves out when the page also moves focus with nothing newly focused', () => {
    const background = settledKinds(
      press({ focused: [{ selector: '#chat', tiny: false }], finalSelector: '#chat' }),
    );
    expect(background.has('focus-moved')).toBe(true);
    expect(
      detectSettledChange(
        confirmed({
          focused: [
            { selector: '#size', tiny: false },
            { selector: '#chat', tiny: false },
          ],
          finalSelector: '#chat',
          finalRelated: false,
        }),
        '#size',
        background,
      ),
    ).toBeNull();
    expect(settledKinds(press({ focused: [], finalSelector: null })).has('focus-moved')).toBe(
      false,
    );
  });
});

describe('pickPerTrigger', () => {
  it('keeps the strongest change per element, in first-seen order', () => {
    const changes: FocusContextChange[] = [
      { kind: 'focus-moved', tier: 'likely', trigger: '#reports', detail: '#h1' },
      { kind: 'new-window', tier: 'violation', trigger: '#email', detail: 'a' },
      { kind: 'route-change', tier: 'likely', trigger: '#reports', detail: 'http://x/r' },
      { kind: 'modal-opened', tier: 'likely', trigger: '#email', detail: '#d' },
    ];
    expect(pickPerTrigger(changes).map((c) => `${c.trigger} ${c.kind}`)).toEqual([
      '#reports route-change',
      '#email new-window',
    ]);
  });
});

/**
 * A page for the view tests: body (1) > header (2) > link (3, the trigger), and main (4) holding
 * `count` elements with keys from `from`, each a child of `parent` (default: main).
 */
const block = (from: number, count: number, parent = 4): VisibleEntry[] =>
  Array.from({ length: count }, (_, i) => [from + i, parent] as const);
const page = (content: VisibleEntry[], texts: TextEntry[] = []): Snapshot => ({
  visible: [[1, 0], [2, 1], [3, 2], [4, 1], ...content],
  texts,
});
const view = (over: Partial<ViewChange> = {}): ViewChange => ({
  visibleBefore: 40,
  removed: 0,
  added: 0,
  anyChange: false,
  textsGone: [],
  textsNew: [],
  ...over,
});

describe('measureViewChange and isRearranged (#397)', () => {
  it('reports a focus handler that swaps the main content', () => {
    const v = measureViewChange({
      before: page(block(10, 30), [[10, 'Trail shoes, size guide']]),
      after: page(block(100, 30), [[100, 'Customer reviews']]),
      owned: [3],
    });
    expect(v).toEqual({
      visibleBefore: 34,
      removed: 30,
      added: 30,
      anyChange: true,
      textsGone: ['Trail shoes, size guide'],
      textsNew: ['Customer reviews'],
    });
    expect(isRearranged(v)).toBe(true);
    expect(viewVerdict(v)).toBe('replaced');
  });

  it('stays quiet when a hint or a dropdown only adds elements', () => {
    const v = measureViewChange({
      before: page(block(10, 30)),
      after: page([...block(10, 30), ...block(100, 12, 3)]),
      owned: [3],
    });
    expect(v).toMatchObject({ removed: 0, added: 0, anyChange: true });
    expect(isRearranged(v)).toBe(false);
    expect(viewVerdict(v)).toBe('changed');
  });

  it('leaves out a tab panel the focused tab controls, even when it is most of the page', () => {
    // Tab (3) controls the panel (5), which holds 30 elements that are rebuilt on focus.
    const v = measureViewChange({
      before: page([[5, 4], ...block(10, 30, 5)], [[10, 'Monthly plan']]),
      after: page([[5, 4], ...block(100, 30, 5)], [[100, 'Yearly plan']]),
      owned: [3, 5],
    });
    expect(v).toMatchObject({ removed: 0, added: 0, anyChange: true, textsGone: [], textsNew: [] });
    expect(isRearranged(v)).toBe(false);
  });

  it('counts content inside the focused element as its own', () => {
    const v = measureViewChange({
      before: page(block(10, 30, 3)),
      after: page(block(100, 30, 3)),
      owned: [3],
    });
    expect(isRearranged(v)).toBe(false);
  });

  it('needs enough content on the page and a large enough share going away', () => {
    expect(isRearranged(view({ visibleBefore: MIN_VISIBLE_FOR_REPLACED - 1, removed: 19 }))).toBe(
      false,
    );
    expect(isRearranged(view({ visibleBefore: 40, removed: 23 }))).toBe(false);
    expect(isRearranged(view({ visibleBefore: 40, removed: 24 }))).toBe(true);
  });

  it('calls a press with no visible difference unchanged', () => {
    const snap = page(block(10, 30), [[10, 'Overview']]);
    const v = measureViewChange({ before: snap, after: snap, owned: [3] });
    expect(viewVerdict(v)).toBe('unchanged');
    // A text swapped in place (a view redrawn with textContent) is a change.
    const swapped = measureViewChange({
      before: snap,
      after: page(block(10, 30), [[10, 'Reports']]),
      owned: [3],
    });
    expect(viewVerdict(swapped)).toBe('changed');
  });

  it('shortens long texts and keeps three of each', () => {
    const long = 'x'.repeat(500);
    const v = measureViewChange({
      before: page(block(10, 30), [
        [10, long],
        [11, 'b'],
        [12, 'c'],
        [13, 'd'],
      ]),
      after: page(block(100, 30)),
      owned: [3],
    });
    expect(v.textsGone).toHaveLength(3);
    expect(v.textsGone[0]?.length).toBe(80);
  });

  it('handles a deep or broken parent chain quickly', () => {
    const chain: VisibleEntry[] = Array.from({ length: 5000 }, (_, i) => [10 + i, 9 + i] as const);
    const started = Date.now();
    const v = measureViewChange({
      before: { visible: chain, texts: [] },
      after: { visible: [], texts: [] },
      owned: [9],
    });
    expect(Date.now() - started).toBeLessThan(2000);
    // Past the depth limit the chain no longer counts as owned.
    expect(v.removed).toBeGreaterThan(0);
  });
});

describe('content replaced on focus (#397)', () => {
  it('asks about most of the page being replaced (needs-review)', () => {
    const v = view({ visibleBefore: 40, removed: 30, added: 28, anyChange: true });
    const r = detectContextChangeOnFocus(press({ view: v }));
    expect(r).toEqual({
      kind: 'content-replaced',
      tier: 'needs-review',
      trigger: '#email',
      view: v,
    });
    const change = r as FocusContextChange;
    expect(describeContextChange(change, '"Reviews"')).toMatch(
      /replaces most of what is on the page \(30 of 40 visible elements went away\)/,
    );
    const q = contextChangeQuestion(change, '"Reviews"');
    expect(q).toMatch(/^Most of the page went away when "Reviews" received keyboard focus/);
    expect(q?.endsWith('?')).toBe(true);
  });

  it('stays quiet for content that only grows or changes a little', () => {
    expect(
      detectContextChangeOnFocus(press({ view: view({ added: 15, anyChange: true }) })),
    ).toBeNull();
    expect(
      detectContextChangeOnFocus(press({ view: view({ removed: 5, anyChange: true }) })),
    ).toBeNull();
  });

  it('prefers a stronger kind from the same press, and skips sentinels and removed focus', () => {
    const v = view({ removed: 30, anyChange: true });
    expect(detectContextChangeOnFocus(press({ view: v, modalsOpened: ['#d'] }))).toMatchObject({
      kind: 'modal-opened',
    });
    expect(
      detectContextChangeOnFocus(press({ view: v, focused: [{ selector: '#s', tiny: true }] })),
    ).toBeNull();
    expect(detectContextChangeOnFocus(press({ view: v, finalSelector: null }))).toBeNull();
  });

  it('asks no question for the other tiers', () => {
    expect(
      contextChangeQuestion(
        { kind: 'route-change', tier: 'likely', trigger: '#r', detail: 'http://x/r' },
        '"R"',
      ),
    ).toBeUndefined();
  });

  it('ranks below every other kind for the same element', () => {
    const changes: FocusContextChange[] = [
      { kind: 'content-replaced', tier: 'needs-review', trigger: '#r' },
      {
        kind: 'route-change',
        tier: 'likely',
        trigger: '#r',
        detail: 'http://x/r',
        confirmed: true,
      },
    ];
    expect(pickPerTrigger(changes)).toEqual([changes[1]]);
  });
});

describe('route changes and what they changed on screen (#397)', () => {
  const route = (over: Partial<FocusPressInput> = {}): FocusPressInput =>
    press({
      focused: [{ selector: '#reports', tiny: false }],
      finalSelector: '#reports',
      routeChanges: [{ from: 'http://x/app', to: 'http://x/app/reports', via: 'push' }],
      ...over,
    });

  it('asks when the address changed but nothing visible did (needs-review)', () => {
    const r = detectSettledChange(route(), '#reports', new Set(), view());
    expect(r).toMatchObject({ kind: 'route-change', tier: 'needs-review', confirmed: true });
    const q = contextChangeQuestion(r as FocusContextChange, '"Reports"');
    expect(q).toMatch(/address changed to http:\/\/x\/app\/reports when "Reports"/);
    expect(q?.endsWith('?')).toBe(true);
  });

  it('keeps a route change that changed or replaced the view likely, with the measurement', () => {
    const changed = view({ anyChange: true, textsNew: ['Reports'] });
    expect(detectSettledChange(route(), '#reports', new Set(), changed)).toMatchObject({
      tier: 'likely',
      view: changed,
    });
    const replaced = view({ removed: 30, added: 30, anyChange: true });
    expect(detectSettledChange(route(), '#reports', new Set(), replaced)).toMatchObject({
      tier: 'likely',
      view: replaced,
    });
  });

  it('stays likely when the view was not measured', () => {
    expect(detectSettledChange(route(), '#reports')).toMatchObject({ tier: 'likely' });
  });
});

describe('focus handlers that move focus (#397)', () => {
  it('recognises a handler that calls focus(), on a timer or not', () => {
    expect(
      handlerMovesFocus(
        '() => { setTimeout(() => { if (document.activeElement === size) quantity.focus(); }, 150); }',
      ),
    ).toBe(true);
    expect(handlerMovesFocus('function onfocus(event) { next.focus () }')).toBe(true);
    expect(handlerMovesFocus('() => { hint.hidden = false; }')).toBe(false);
    expect(handlerMovesFocus('() => select(tab)')).toBe(false);
    expect(handlerMovesFocus('() => note.select()')).toBe(false);
  });

  it('reads a bounded part of a long adversarial source quickly', () => {
    const started = Date.now();
    expect(handlerMovesFocus('.focus'.repeat(50_000) + ' '.repeat(50_000))).toBe(false);
    expect(handlerMovesFocus('x'.repeat(10_000) + '.focus(')).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('names reached elements with such a handler, once, in walk order', () => {
    const presses: PressWindow[] = [
      { trigger: '#name', pressAt: 0 },
      { trigger: '#size', pressAt: 100 },
      { trigger: '#sentinel', pressAt: 200, tiny: true },
      { trigger: '#country', pressAt: 300 },
      { trigger: '#size', pressAt: 900 },
    ];
    const movers = new Set(['#size', '#sentinel', '#country', '#unreached']);
    expect(focusHandlerCandidates(presses, movers)).toEqual(['#size', '#country']);
    // Elements the walk already reported are not confirmed again.
    expect(focusHandlerCandidates(presses, movers, new Set(['#country']))).toEqual(['#size']);
    expect(focusHandlerCandidates(presses, new Set())).toEqual([]);
  });
});
