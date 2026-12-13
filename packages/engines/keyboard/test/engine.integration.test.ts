import { ensureHelpers, type Page, type PassInput, type StateMeta } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { createKeyboardEngine } from '../src/index.js';
import { walkFocus } from '../src/lib/walker.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scan = async (path: string, options: { state?: string; stateMeta?: StateMeta } = {}) =>
  createKeyboardEngine().run((await harness.open(path, options)).ctx);

/** The state explorer (S03) hands over overlay states like this; here we build them by hand. */
const dialogState = (trigger: string): { state: string; stateMeta: StateMeta } => ({
  state: `modal:open${trigger}`,
  stateMeta: {
    kind: 'modal',
    triggerSelector: trigger,
    replay: async (page: Page) => {
      await page.click(trigger);
    },
  },
});

const summary = (findings: Finding[]) =>
  findings.map((f) => `${f.ruleId} [${f.tier}] ${f.target.selector}`);

describe('engine-keyboard (integration)', () => {
  describe('correct patterns produce zero findings', () => {
    it.each([
      'blank.html',
      'index.html',
      'keyboard/ok.html',
      'states/ok.html',
      'keyboard/focus-order-backward-ok.html',
      'keyboard/focus-order-two-column-ok.html',
      'keyboard/focus-not-visible-ok.html',
      'keyboard/focus-obscured-ok.html',
      'keyboard/keyboard-trap-ok.html',
      'keyboard/keyboard-trap-video-ok.html',
      'keyboard/keyboard-trap-advised-exit-ok.html',
      'keyboard/modal-contained-ok.html',
      'keyboard/modal-focus-listener-trap-ok.html',
      'keyboard/click-not-focusable-ok.html',
      'keyboard/escape-does-not-close-ok.html',
      'keyboard/focus-not-returned-ok.html',
      'keyboard/overlay-focus-not-moved-ok.html',
      'keyboard/skip-link-broken-ok.html',
      'keyboard/skip-link-missing-ok.html',
      'keyboard/skip-link-missing-layout-nav-ok.html',
      'keyboard/skip-link-lands-before-nav-ok.html',
      'keyboard/skip-button-ok.html',
      'keyboard/context-change-on-focus-ok.html',
      'keyboard/context-change-on-focus-moved-ok.html',
      'keyboard/focus-removed-ok.html',
      'keyboard/shadow-dom-components-ok.html',
      'wcag/1-2-2-captions-ok.html',
    ])('%s', async (path) => {
      expect(summary(await scan(path))).toEqual([]);
    });

    it.each([
      ['states/ok.html', '#open-settings'],
      ['keyboard/escape-does-not-close-ok.html', '#open-filters'],
      ['keyboard/focus-not-returned-ok.html', '#open-share'],
      ['keyboard/overlay-focus-not-moved-ok.html', '#open-help'],
    ])('%s in its dialog state', async (path, trigger) => {
      expect(summary(await scan(path, dialogState(trigger)))).toEqual([]);
    });
  });

  describe('context change on focus (3.2.1)', () => {
    it('reports the field that opens a window when it receives focus, without opening it', async () => {
      const fx = await harness.open('keyboard/context-change-on-focus.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#email',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['3.2.1']);
      expect(f.evidence.data).toMatchObject({ change: 'new-window', detail: '../index.html' });
      expect(f.evidence.focusPath?.some((s) => s.selector === '#email')).toBe(true);
      expect(fx.page.context().pages()).toHaveLength(1);
      expect(summary(findings)).toEqual(['keyboard/context-change-on-focus [violation] #email']);
    });

    it('reports links that navigate on focus and keeps the page loaded', async () => {
      const fx = await harness.open('keyboard/context-change-on-focus-navigation.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#orders-link',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ change: 'navigation' });
      expect(String(f.evidence.data?.['detail'])).toMatch(/section=orders$/);
      expect(summary(findings)).toEqual([
        'keyboard/context-change-on-focus [violation] #orders-link',
        'keyboard/context-change-on-focus [violation] #settings-link',
      ]);
      expect(fx.page.url()).toBe(fx.url);
    });

    it('sees a focus handler that moves focus to another field (#128)', async () => {
      const findings = await scan('keyboard/context-change-on-focus-moved.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#country',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ change: 'focus-moved', detail: '#postcode' });
      expect(summary(findings)).toEqual(['keyboard/context-change-on-focus [likely] #country']);
    });
  });

  describe('focus removed by script (F55, #130)', () => {
    it('reports each control that loses focus when Tab reaches it, once, and walks on', async () => {
      const fx = await harness.open('keyboard/focus-removed.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      // One owner: no focus-not-visible or context-change finding on the same elements.
      expect(summary(findings)).toEqual([
        'keyboard/focus-removed [violation] #nav-bread',
        'keyboard/focus-removed [violation] #nav-cakes',
        'keyboard/focus-removed [violation] #order',
      ]);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/focus-removed',
        selector: '#nav-bread',
      });
      expect(f.wcag).toEqual(['2.4.7', '2.1.1', '3.2.1']);
      expect(f.target.name).toBe('Bread');
      expect(f.evidence.focusPath?.map((s) => s.selector)).toContain('#nav-bread');
    });

    it('keeps walking past focus that was removed, to the end of the page', async () => {
      const { page } = (await harness.open('keyboard/focus-removed.html')).ctx;
      await ensureHelpers(page);
      const walk = await walkFocus(page, { maxStops: 50 });
      expect(walk.end).toBe('wrapped');
      expect(walk.stops.map((s) => [s.selector, s.dropped ?? false])).toEqual([
        ['#nav-bread', true],
        ['#nav-cakes', true],
        ['#nav-visit', false],
        ['#order', true],
        ['#opening-hours', false],
      ]);
    });
  });

  it('finds the backward focus jump and marks it in the focus path', async () => {
    const findings = await scan('keyboard/focus-order-backward.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-order-backward',
      selector: '#last-name',
    });
    expect(f.tier).toBe('likely');
    const path = f.evidence.focusPath ?? [];
    expect(path.map((s) => s.selector)).toEqual([
      '#first-name',
      '#country',
      '#last-name',
      '#submit',
    ]);
    expect(path.filter((s) => s.backward).map((s) => s.selector)).toEqual(['#last-name']);
  });

  describe('web components (#82)', () => {
    it('walks past two instances of one component to the end of the page', async () => {
      const { page } = (await harness.open('keyboard/shadow-dom-components-ok.html')).ctx;
      await ensureHelpers(page);
      const walk = await walkFocus(page, { maxStops: 50 });
      expect(walk.end).toBe('wrapped');
      expect(walk.stops.map((s) => s.selector)).toEqual([
        'body > main > ul > li:nth-of-type(1) > qty-stepper >>> button:nth-of-type(1)',
        'body > main > ul > li:nth-of-type(1) > qty-stepper >>> button:nth-of-type(2)',
        'body > main > ul > li:nth-of-type(2) > qty-stepper >>> button:nth-of-type(1)',
        'body > main > ul > li:nth-of-type(2) > qty-stepper >>> button:nth-of-type(2)',
        '#checkout',
      ]);
      expect(walk.stops.map((s) => s.name)).toEqual([
        'Fewer notebooks',
        'More notebooks',
        'Fewer pencils',
        'More pencils',
        'Checkout',
      ]);
    });

    it('finds the barrier after the components', async () => {
      const findings = await scan('keyboard/shadow-dom-components.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/focus-not-visible',
        selector: '#checkout',
      });
      expect(f.tier).toBe('violation');
      expect(summary(findings)).toEqual(['keyboard/focus-not-visible [violation] #checkout']);
    });
  });

  it('finds focus indicators that were removed', async () => {
    const findings = await scan('keyboard/focus-not-visible.html');
    for (const selector of ['#link-home', '#link-pricing', '#link-contact']) {
      const f = expectFinding(findings, { ruleId: 'keyboard/focus-not-visible', selector });
      expect(f.tier).toBe('violation');
      expect(f.evidence.screenshot).toMatch(/^memory:/);
    }
  });

  it('asks for review of a faint focus outline', async () => {
    const findings = await scan('keyboard/focus-low-contrast.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#link-home',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toContain('1.4.11');
    expectNoFinding(findings, { tier: 'violation' });
  });

  it('finds links hidden under a sticky footer', async () => {
    const findings = await scan('keyboard/focus-obscured.html');
    expectFinding(findings, { ruleId: 'keyboard/focus-obscured', selector: '#terms-link' });
    expectNoFinding(findings, { ruleId: 'keyboard/focus-obscured', selector: '#promo-link' });
    // The hidden focus ring is a consequence of 2.4.11, not a separate 2.4.7 failure.
    expectNoFinding(findings, { ruleId: 'keyboard/focus-not-visible' });
  });

  describe('2.4.11 exception for content opened by the user', () => {
    const page = 'keyboard/focus-obscured-dismissible-ok.html';
    const opened = (blockEscape: boolean) => ({
      state: 'disclosure:open#help-panel',
      stateMeta: {
        kind: 'disclosure',
        triggerSelector: '#help-toggle',
        replay: async (p: Page) => {
          if (blockEscape)
            await p.evaluate(() =>
              window.addEventListener(
                'keydown',
                (e) => e.key === 'Escape' && e.stopImmediatePropagation(),
                true,
              ),
            );
          await p.click('#help-toggle');
        },
      },
    });

    it('accepts a covered link when Escape closes the panel without moving focus', async () => {
      expect(summary(await scan(page, opened(false)))).toEqual([]);
    });

    it('still reports it when the panel cannot be dismissed', async () => {
      const f = expectFinding(await scan(page, opened(true)), {
        ruleId: 'keyboard/focus-obscured',
        selector: '#scan-guide',
      });
      expect(f.tier).toBe('violation');
    });
  });

  it('finds the keyboard trap', async () => {
    const findings = await scan('keyboard/keyboard-trap.html');
    const f = expectFinding(findings, { ruleId: 'keyboard/keyboard-trap', selector: '#editor' });
    expect(f.tier).toBe('violation');
    expect(f.evidence.data).toMatchObject({ cycle: ['#editor'], escapedAfterEscape: false });
  });

  describe('walk gaps (ADR 0026, decision 52)', () => {
    const reports = async (path: string) => {
      const fx = await harness.open(path);
      const seen: { reason: string; ruleId?: string }[] = [];
      await createKeyboardEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
      });
      return seen;
    };

    it('reports one engine-wide gap when a trap ends the walk in a cycle', async () => {
      expect(await reports('keyboard/keyboard-trap.html')).toEqual([{ reason: 'incomplete' }]);
    });

    it('reports nothing when the walk wraps out of the page', async () => {
      expect(await reports('keyboard/ok.html')).toEqual([]);
    });

    it('reports nothing when Tab steps through a video player’s own controls', async () => {
      expect(await reports('wcag/1-2-2-captions-ok.html')).toEqual([]);
    });

    it('reports nothing for two instances of one web component (#82)', async () => {
      expect(await reports('keyboard/shadow-dom-components-ok.html')).toEqual([]);
    });
  });

  it('still finds the trap when the exit key the page advises does nothing', async () => {
    const findings = await scan('keyboard/keyboard-trap-advised-exit-broken.html');
    const f = expectFinding(findings, { ruleId: 'keyboard/keyboard-trap', selector: '#editor' });
    expect(f.tier).toBe('violation');
    expect(f.evidence.data).toMatchObject({
      advisedKeys: ['Control+m'],
      escapedByAdvisedKey: false,
    });
    expect(f.message).toContain('Control+m');
  });

  it('asks for review when the trapped loop holds a help link', async () => {
    const findings = await scan('keyboard/keyboard-trap-help-link.html');
    const f = expectFinding(findings, { ruleId: 'keyboard/keyboard-trap', selector: '#crop' });
    expect(f.tier).toBe('needs-review');
    expect(f.confidence).toBe(0.5);
    expect(f.question).toContain('Keyboard help');
    expect(findings.filter((x) => x.ruleId === 'keyboard/keyboard-trap')).toHaveLength(1);
  });

  it('finds mouse-only controls (onclick and addEventListener)', async () => {
    expectFinding(await scan('keyboard/clickable-div.html'), {
      ruleId: 'keyboard/click-not-focusable',
      selector: '#pay-now',
    });
    const f = expectFinding(await scan('keyboard/click-not-focusable.html'), {
      ruleId: 'keyboard/click-not-focusable',
      selector: '#wishlist',
    });
    expect(f.tier).toBe('likely');
    expect(f.evidence.data).toMatchObject({ clickListener: true });
  });

  it('finds a broken skip link', async () => {
    const f = expectFinding(await scan('keyboard/skip-link-broken.html'), {
      ruleId: 'keyboard/skip-link-broken',
      selector: '#skip-link',
    });
    expect(f.tier).toBe('violation');
  });

  it('asks about bypassing long navigation without skip link, landmarks or headings', async () => {
    const f = expectFinding(await scan('keyboard/skip-link-missing.html'), {
      ruleId: 'keyboard/skip-link-missing',
      selector: '#site-header',
    });
    expect(f.tier).toBe('needs-review');
  });

  describe('bypass blocks (2.4.1)', () => {
    const scanWithPasses = async (path: string) => {
      const fx = await harness.open(path);
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      const findings = await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      return { findings, passes };
    };

    it('asks about a menu laid out in a table when the only heading is above it', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-missing-layout-nav.html',
      );
      const f = expectFinding(findings, {
        ruleId: 'keyboard/skip-link-missing',
        selector: '#site-menu',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({
        leadingNavStops: 8,
        hasHeadingAfterBlockStart: false,
      });
      expect(passes).toEqual([]);
    });

    it('counts menu links that drop focus as part of the block (F55, #130)', async () => {
      const fx = await harness.open('keyboard/skip-link-missing-layout-nav.html');
      // Menu links that blur themselves on focus (F55). The walk records them as dropped stops
      // and goes on, so it measures the whole block itself.
      await fx.page.evaluate(() => {
        for (const a of Array.from(document.querySelectorAll('#site-menu tr:nth-of-type(3) a')))
          a.addEventListener('focus', () => (a as HTMLElement).blur());
      });
      const findings = await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      const f = expectFinding(findings, {
        ruleId: 'keyboard/skip-link-missing',
        selector: '#site-menu',
      });
      expect(f.evidence.data).toMatchObject({ leadingNavStops: 8 });
      expect(f.evidence.data).not.toHaveProperty('stopsAfterFocusLost');
      expect(findings.filter((x) => x.ruleId === 'keyboard/focus-removed')).toHaveLength(6);
    });

    it('asks when the skip link lands before the menu it should skip', async () => {
      const { findings, passes } = await scanWithPasses('keyboard/skip-link-lands-before-nav.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/skip-link-missing',
        selector: '#recipe-menu',
      });
      expect(f.message).toContain('`#page`');
      expect(f.evidence.data).toMatchObject({ leadingNavStops: 6, skipLinksFollowed: ['#page'] });
      expect(f.evidence.focusPath?.[0]?.name).toBe('Breakfast');
      expect(passes).toEqual([]);
    });

    it('records a page-level pass when skip links lead past every menu (ADR 0003)', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-lands-before-nav-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([
        expect.objectContaining({
          ruleId: 'keyboard/skip-link-missing',
          wcag: ['2.4.1'],
          selector: 'html',
        }),
      ]);
      // From the app's two skip links it carries on from the one that gets furthest.
      expect(passes[0]?.evidence?.data).toMatchObject({
        skipLinks: [{ href: '#page' }, { href: '#recipe-menu' }, { href: '#recipe' }],
        leadingNavStopsAfter: 1,
      });
    });

    it('presses a scripted skip button and records the pass it verified', async () => {
      const { findings, passes } = await scanWithPasses('keyboard/skip-button-ok.html');
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([
        expect.objectContaining({ ruleId: 'keyboard/skip-link-missing', selector: 'html' }),
      ]);
      expect(passes[0]?.evidence?.data).toMatchObject({ skipLinks: [{ href: '#recipe' }] });
    });

    it('does not trust a fragment the URL already had when a skip button does nothing', async () => {
      const fx = await harness.open('keyboard/skip-button-ok.html');
      await fx.page.evaluate(() => {
        document.querySelector('button')?.removeAttribute('onclick');
        location.hash = 'recipe';
      });
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(summary(await createKeyboardEngine().run(fx.ctx))).toEqual([]);
      await fx.close();
      expect(passes).toEqual([]);
    });

    it('records no pass when headings, not a skip link, are the bypass', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-missing-layout-nav-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([]);
    });

    it('records no pass when the only skip link is broken', async () => {
      const { passes } = await scanWithPasses('keyboard/skip-link-broken.html');
      expect(passes).toEqual([]);
    });
  });

  describe('overlay states (stateMeta from the state explorer)', () => {
    it('reports nothing about overlays in the default state', async () => {
      for (const path of [
        'keyboard/escape-does-not-close.html',
        'keyboard/focus-not-returned.html',
        'keyboard/overlay-focus-not-moved.html',
        'states/modal-focus.html',
      ]) {
        expect(summary(await scan(path))).toEqual([]);
      }
    });

    it('finds both modal-focus issues: focus not moved in, focus not returned', async () => {
      const findings = await scan('states/modal-focus.html', dialogState('#open-settings'));
      expectFinding(findings, {
        ruleId: 'keyboard/overlay-focus-not-moved',
        selector: '#settings-dialog',
      });
      const back = expectFinding(findings, {
        ruleId: 'keyboard/focus-not-returned',
        selector: '#close-settings',
      });
      expect(back.evidence.data).toMatchObject({ closedBy: 'close-control' });
      expectNoFinding(findings, { tier: 'violation' });
    });

    it('asks about a dialog that ignores Escape', async () => {
      const findings = await scan(
        'keyboard/escape-does-not-close.html',
        dialogState('#open-filters'),
      );
      expect(summary(findings)).toEqual([
        'keyboard/escape-does-not-close [needs-review] #filters-dialog',
      ]);
    });

    it('finds focus not returned after Escape closes the dialog', async () => {
      const findings = await scan('keyboard/focus-not-returned.html', dialogState('#open-share'));
      expect(summary(findings)).toEqual(['keyboard/focus-not-returned [likely] #share-dialog']);
    });

    it('finds a dialog that does not take focus', async () => {
      const findings = await scan(
        'keyboard/overlay-focus-not-moved.html',
        dialogState('#open-help'),
      );
      expect(summary(findings)).toEqual(['keyboard/overlay-focus-not-moved [likely] #help-dialog']);
    });
  });
});
