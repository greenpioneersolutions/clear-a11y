import {
  contextChangeOnFocusRule,
  describeContextChange,
  detectContextChangeOnFocus,
  detectSettledChange,
  isRouteChange,
  lateCandidates,
  pickPerTrigger,
  settledKinds,
  type FocusContextChange,
  type FocusPressInput,
  type LateEvent,
  type PressWindow,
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
      press({ routeChanges: [{ from: 'http://x/a?s=1', to: 'http://x/a?s=2', via: 'push' }] }),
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

  it('ignores hash-only route changes and kinds outside the settle window (focus moved, modals)', () => {
    expect(
      detectSettledChange(
        confirmed({
          routeChanges: [{ from: 'http://x/a', to: 'http://x/a#b', via: 'push' }],
          modalsOpened: ['#d'],
          finalSelector: '#elsewhere',
          finalRelated: false,
        }),
        '#help',
      ),
    ).toBeNull();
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
