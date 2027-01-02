import {
  ensureHelpers,
  VIEWPORTS,
  type Page,
  type PassInput,
  type StateMeta,
} from '@clear-a11y/browser';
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

/** A menu state as the state explorer hands it over: a button that showed a list of links. */
const menuState = (trigger: string): { state: string; stateMeta: StateMeta } => ({
  state: `menu:open${trigger}`,
  stateMeta: {
    kind: 'menu',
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
      // A column of links beside the headlines, as on W3C BAD before/home (#196).
      'keyboard/focus-order-column-revisit-links-ok.html',
      'keyboard/focus-order-row-reverse-ok.html',
      'keyboard/focus-order-positive-tabindex-ok.html',
      'keyboard/focus-order-nested-nav-ok.html',
      'keyboard/focus-order-rtl-ok.html',
      // Two independent links swapped by float, as on the GDS "Content identified by location"
      // page (#196).
      'keyboard/focus-order-float-links-ok.html',
      // A frame whose page has nothing to focus, as on the GDS iframe pages (#196).
      'keyboard/frame-text-only-ok.html',
      // A panel without a dialog role right after its button: the next Tab goes into it (#196).
      'keyboard/overlay-beside-trigger-ok.html',
      'keyboard/focus-order-opened-content-ok.html',
      'keyboard/focus-invisible-run-ok.html',
      'keyboard/overlay-focus-not-contained-dialog-ok.html',
      'keyboard/focus-not-visible-ok.html',
      'keyboard/focus-shift-only-ok.html',
      'keyboard/focus-invisible-stop-ok.html',
      'keyboard/focus-visible-widgets-ok.html',
      'keyboard/focus-visible-patterns-ok.html',
      'keyboard/focus-ring-contrast-ok.html',
      // Forced colors (#192): a transparent outline next to a box shadow, and an outline drawn
      // under @media (forced-colors: active).
      'keyboard/focus-not-visible-forced-colors-ok.html',
      // Nine copies of one tooltip component: sampled by shape, finished in time.
      'visual/hover-content-many-icons-ok.html',
      // Arrow-key focus inside widgets (#192): every item they move to shows focus.
      'widgets/tabs-selected-state-ok.html',
      'widgets/listbox-keyboard-ok.html',
      'widgets/combobox-keyboard-ok.html',
      'widgets/tree-keyboard-ok.html',
      'widgets/grid-keyboard-ok.html',
      'widgets/radio-group-keyboard-ok.html',
      'keyboard/focus-obscured-ok.html',
      'keyboard/keyboard-trap-ok.html',
      'keyboard/keyboard-trap-video-ok.html',
      'keyboard/keyboard-trap-advised-exit-ok.html',
      'keyboard/modal-contained-ok.html',
      'keyboard/modal-focus-listener-trap-ok.html',
      // A modal dialog opened by a button that keeps focus inside while open (#196).
      'keyboard/keyboard-trap-modal-ok.html',
      'keyboard/click-not-focusable-ok.html',
      'keyboard/escape-does-not-close-ok.html',
      'keyboard/escape-does-not-close-disclosure-ok.html',
      'keyboard/focus-not-returned-ok.html',
      'keyboard/overlay-focus-not-moved-ok.html',
      'keyboard/overlay-focus-not-contained-ok.html',
      'keyboard/skip-link-broken-ok.html',
      'keyboard/skip-link-missing-ok.html',
      'keyboard/skip-link-missing-layout-nav-ok.html',
      'keyboard/skip-link-lands-before-nav-ok.html',
      'keyboard/skip-button-ok.html',
      'keyboard/skip-link-late-ok.html',
      'keyboard/skip-link-broken-translated-ok.html',
      'keyboard/skip-link-missing-main-after-nav-ok.html',
      'keyboard/skip-link-missing-toggle-ok.html',
      'keyboard/skip-link-missing-toggle-between-ok.html',
      'keyboard/skip-link-missing-content-first-ok.html',
      'keyboard/skip-link-missing-hamburger-ok.html',
      'keyboard/context-change-on-focus-ok.html',
      'keyboard/context-change-on-focus-moved-ok.html',
      'keyboard/context-change-on-focus-route-ok.html',
      // Tabs that redraw their panel on focus, a fly-out menu and hints shown on focus (#397).
      'keyboard/context-change-on-focus-rearranged-ok.html',
      'keyboard/context-change-on-focus-delayed-ok.html',
      // A hint shown in the page flow when a field gets focus: content, not context (#397).
      'keyboard/context-change-on-focus-hint-ok.html',
      'keyboard/window-opened-on-load-ok.html',
      'keyboard/focus-removed-ok.html',
      'keyboard/keyboard-trap-refocus-ok.html',
      'keyboard/iframe-excluded-from-tab-order-ok.html',
      'keyboard/shadow-dom-components-ok.html',
      'keyboard/hover-only-content-ok.html',
      // A hover submenu whose button calls the page's own global open(): never stubbed (#583).
      'keyboard/hover-link-unreachable-page-open-ok.html',
      // Tooltips drawn with CSS generated content that show on focus too, a link effect that
      // draws its own text again, and an arrow (#193).
      'keyboard/hover-only-content-css-ok.html',
      // Titles that repeat visible text, and an abbreviation expanded with abbr title (#193).
      'keyboard/title-only-content-ok.html',
      // An abbr title on a correct-pattern page of another engine.
      'visual/link-color-only-ok.html',
      'keyboard/double-click-only-ok.html',
      'keyboard/click-not-focusable-delegated-ok.html',
      'wcag/1-2-2-captions-ok.html',
    ])('%s', async (path) => {
      expect(summary(await scan(path))).toEqual([]);
    });

    it.each([
      ['states/ok.html', '#open-settings'],
      ['keyboard/escape-does-not-close-ok.html', '#open-filters'],
      ['keyboard/focus-not-returned-ok.html', '#open-share'],
      ['keyboard/overlay-focus-not-moved-ok.html', '#open-help'],
      ['keyboard/overlay-focus-not-contained-dialog-ok.html', '#open-address'],
      // Tab stays in the open dialog on purpose: no trap, and the walk doesn't go on behind it.
      ['keyboard/keyboard-trap-modal-ok.html', '#open-seats'],
    ])('%s in its dialog state', async (path, trigger) => {
      expect(summary(await scan(path, dialogState(trigger)))).toEqual([]);
    });

    // APG disclosure navigation: the list opens in the page flow, so it is not an overlay and
    // Escape is not expected to close it, even though the state explorer calls it a menu.
    it('keyboard/escape-does-not-close-disclosure-ok.html in its menu state', async () => {
      expect(
        summary(
          await scan(
            'keyboard/escape-does-not-close-disclosure-ok.html',
            menuState('#account-toggle'),
          ),
        ),
      ).toEqual([]);
    });

    // F85 correct pattern: the menu follows its button, so the next Tab goes into it (#196).
    it('keyboard/focus-order-opened-content-ok.html in its menu state', async () => {
      expect(
        summary(
          await scan('keyboard/focus-order-opened-content-ok.html', menuState('#shop-button')),
        ),
      ).toEqual([]);
    });

    it('widgets/unmarked-widget-keyboard-ok.html in its account menu state', async () => {
      const findings = await scan(
        'widgets/unmarked-widget-keyboard-ok.html',
        menuState('#account-toggle'),
      );
      expectNoFinding(findings, { ruleId: 'keyboard/escape-does-not-close' });
    });
  });

  describe('an overlay state that does not open again after its close check', () => {
    // On a busy machine the trigger can miss the replay's time limit after the reload (seen on CI
    // with the docs site's mobile menu). The walk must not run on a page that is not in the state.
    /** Replays the dialog state; the calls numbered in `fails` (1 = the harness's) time out. */
    const flaky = (fails: number[]): { state: string; stateMeta: StateMeta } => {
      let calls = 0;
      return {
        state: 'modal:open#open-settings',
        stateMeta: {
          kind: 'modal',
          triggerSelector: '#open-settings',
          replay: async (page: Page) => {
            calls += 1;
            if (fails.includes(calls)) throw new Error('locator.click: Timeout 2000ms exceeded.');
            await page.click('#open-settings');
          },
        },
      };
    };

    it('keeps the close checks and reports the rest of the state as incomplete', async () => {
      const fx = await harness.open('states/ok.html', flaky([2, 3]));
      const incomplete: string[] = [];
      fx.ctx.reportIncomplete = (reason) => incomplete.push(reason);
      expect(summary(await createKeyboardEngine().run(fx.ctx))).toEqual([]);
      expect(incomplete).toEqual(['incomplete']);
    });

    it('tries once more before giving up', async () => {
      const fx = await harness.open('states/ok.html', flaky([2]));
      const incomplete: string[] = [];
      fx.ctx.reportIncomplete = (reason) => incomplete.push(reason);
      expect(summary(await createKeyboardEngine().run(fx.ctx))).toEqual([]);
      expect(incomplete).toEqual([]);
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

    it('confirms a single-page app route change on focus and puts the address back (#231)', async () => {
      const fx = await harness.open('keyboard/context-change-on-focus-route.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#reports-link',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ change: 'route-change', confirmed: true });
      expect(String(f.evidence.data?.['detail'])).toMatch(/view=reports$/);
      expect(summary(findings)).toEqual([
        'keyboard/context-change-on-focus [likely] #reports-link',
      ]);
      expect(fx.page.url()).toBe(fx.url);
    });

    it('asks about a focus handler that replaces most of the page (#397)', async () => {
      const findings = await scan('keyboard/context-change-on-focus-rearranged.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#reviews-link',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/\?$/);
      expect(f.evidence.data).toMatchObject({ change: 'content-replaced' });
      const view = f.evidence.data?.['view'] as { removed: number; visibleBefore: number };
      expect(view.removed / view.visibleBefore).toBeGreaterThanOrEqual(0.6);
      expect(summary(findings)).toEqual([
        'keyboard/context-change-on-focus [needs-review] #reviews-link',
      ]);
    });

    it('confirms focus a handler moves away on a timer (#397)', async () => {
      const findings = await scan('keyboard/context-change-on-focus-delayed.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#size',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({
        change: 'focus-moved',
        detail: '#quantity',
        confirmed: true,
      });
    });

    it('confirms a timed focus move that only happens while the element keeps focus (#397)', async () => {
      const findings = await scan('keyboard/context-change-on-focus-delayed-guarded.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#colour',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({
        change: 'focus-moved',
        detail: '#engraving',
        confirmed: true,
      });
    });

    it('catches windows opened on a timer after focus and through a script-clicked link (#231)', async () => {
      const fx = await harness.open('keyboard/context-change-on-focus-late.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      expect(summary(findings)).toEqual([
        'keyboard/context-change-on-focus [violation] #help-link',
        'keyboard/context-change-on-focus [violation] #guide-link',
      ]);
      const help = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#help-link',
      });
      expect(help.evidence.data).toMatchObject({
        change: 'new-window',
        detail: '../index.html',
        confirmed: true,
      });
      const guide = expectFinding(findings, {
        ruleId: 'keyboard/context-change-on-focus',
        selector: '#guide-link',
      });
      expect(guide.evidence.data).toMatchObject({ change: 'new-window', confirmed: true });
      expect(String(guide.evidence.data?.['detail'])).toMatch(/guide=sizes$/);
      // Popups that really opened were closed.
      await expect.poll(() => fx.page.context().pages().length).toBe(1);
    });
  });

  describe('window opened on page load (F52, #231)', () => {
    it('reports a window the page asks for while it loads, without opening it', async () => {
      const fx = await harness.open('keyboard/window-opened-on-load.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/window-opened-on-load',
        selector: 'html',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['3.2.1']);
      expect(f.evidence.data).toMatchObject({
        failure: 'F52',
        windows: ['../index.html'],
        via: ['window.open'],
        blocked: true,
      });
      expect(summary(findings)).toEqual(['keyboard/window-opened-on-load [likely] html']);
    });
  });

  describe('focus removed by script (F55, #130)', () => {
    it('reports each cause of lost focus once, and walks on', async () => {
      const fx = await harness.open('keyboard/focus-removed.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      // One owner: no focus-not-visible or context-change finding on the same elements. Bread and
      // Cakes share one onfocus handler, so they are one finding (#196); the Order button's
      // listener can't be read back from the page, so it stays a finding of its own.
      expect(summary(findings)).toEqual([
        'keyboard/focus-removed [violation] #nav-bread',
        'keyboard/focus-removed [violation] #order',
      ]);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/focus-removed',
        selector: '#nav-bread',
      });
      expect(f.wcag).toEqual(['2.4.7', '2.1.1', '3.2.1']);
      expect(f.target.name).toBe('Bread');
      expect(f.evidence.focusPath?.map((s) => s.selector)).toContain('#nav-bread');
      expect(f.evidence.data).toMatchObject({
        sameCause: { stops: 2, cause: 'onfocus="this.blur()"', selectors: ['#nav-cakes'] },
      });
      expect(f.message).toContain('"Cakes"');
      const order = expectFinding(findings, {
        ruleId: 'keyboard/focus-removed',
        selector: '#order',
      });
      expect(order.evidence.data).not.toHaveProperty('sameCause');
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

  it.each([
    ['keyboard/focus-order-row-reverse.html', '#back'],
    ['keyboard/focus-order-positive-tabindex.html', '#password'],
    ['keyboard/focus-order-nested-nav.html', '#news'],
    ['keyboard/focus-order-rtl.html', '#continue'],
  ])('finds the backward focus jump on %s', async (path, selector) => {
    const findings = await scan(path);
    expect(summary(findings)).toEqual([`keyboard/focus-order-backward [likely] ${selector}`]);
  });

  it('asks about form fields that Tab reaches down a layout-table cell first (#196)', async () => {
    const findings = await scan('keyboard/focus-order-column-revisit.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-order-backward',
      selector: '#name',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.evidence.data).toMatchObject({ pattern: 'column-revisit', to: '#name' });
    expect(f.question?.endsWith('?')).toBe(true);
  });

  describe('the cause of a backward jump, in the evidence (#196)', () => {
    it.each([
      ['keyboard/focus-order-backward.html', '#last-name', 'grid-placement'],
      ['keyboard/focus-order-row-reverse.html', '#back', 'flex-reverse'],
      ['keyboard/focus-order-positive-tabindex.html', '#password', 'positive-tabindex'],
      ['keyboard/focus-order-rtl.html', '#continue', 'flex-reverse'],
    ])('%s: %s', async (path, selector, cause) => {
      const f = expectFinding(await scan(path), {
        ruleId: 'keyboard/focus-order-backward',
        selector,
      });
      expect(f.evidence.data).toMatchObject({ cause });
      expect(typeof f.evidence.data?.['causeSelector']).toBe('string');
    });

    it('names the container and the property in the message', async () => {
      const f = expectFinding(await scan('keyboard/focus-order-row-reverse.html'), {
        ruleId: 'keyboard/focus-order-backward',
        selector: '#back',
      });
      expect(f.evidence.data).toMatchObject({
        causeProperty: 'flex-direction: row-reverse',
        direction: 'ltr',
      });
      expect(f.message).toContain('`flex-direction: row-reverse`');
    });

    it('reports pager links swapped by float, which are steps in a sequence (#196)', async () => {
      const f = expectFinding(await scan('keyboard/focus-order-float-pager.html'), {
        ruleId: 'keyboard/focus-order-backward',
        selector: '#previous-page',
      });
      expect(f.evidence.data).toMatchObject({ cause: 'float', from: '#next-page' });
    });

    it('reads a right-to-left row from the right', async () => {
      const f = expectFinding(await scan('keyboard/focus-order-rtl.html'), {
        ruleId: 'keyboard/focus-order-backward',
        selector: '#continue',
      });
      expect(f.evidence.data).toMatchObject({ direction: 'rtl', from: '#back', to: '#continue' });
      expect(f.message).toContain('right-to-left');
    });
  });

  describe('content opened far from its control in the Tab order (F85, #196)', () => {
    const page = 'keyboard/focus-order-opened-content.html';

    it('reports a menu added at the end of the page, from the trigger aria-controls', async () => {
      const findings = await scan(page, menuState('#shop-button'));
      expect(summary(findings)).toEqual([
        'keyboard/focus-order-opened-content [likely] #shop-menu',
      ]);
      const f = findings[0] as Finding;
      expect(f.evidence.data).toMatchObject({
        failure: 'F85',
        kind: 'menu',
        trigger: '#shop-button',
        outcome: 'reached',
        stopsBefore: 4,
      });
      expect(f.evidence.focusPath?.map((s) => s.selector)).toEqual([
        '#shop-button',
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.stringContaining('shop-menu'),
      ]);
    });

    it('uses the content the state explorer revealed when the button names none', async () => {
      const findings = await scan(page, {
        state: 'menu:open#shop-menu',
        stateMeta: {
          kind: 'menu',
          triggerSelector: '#shop-button',
          contentSelectors: ['#shop-menu'],
          replay: async (p: Page) => {
            // Only aria-expanded says the button opens something.
            await p.evaluate(() =>
              document.getElementById('shop-button')?.removeAttribute('aria-controls'),
            );
            await p.click('#shop-button');
          },
        },
      });
      expectFinding(findings, {
        ruleId: 'keyboard/focus-order-opened-content',
        selector: '#shop-menu',
      });
    });

    it('reports nothing in the default state', async () => {
      expectNoFinding(await scan(page), { ruleId: 'keyboard/focus-order-opened-content' });
    });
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

  it('finds focus indicators that were removed, once for the shared style', async () => {
    const findings = await scan('keyboard/focus-not-visible.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#link-home',
    });
    expect(f.tier).toBe('violation');
    expect(f.evidence.screenshot).toMatch(/^memory:/);
    // #192 item 3: unfocused, focused and the changed pixels side by side, and the CSS behind it.
    expect(f.evidence.data).toMatchObject({
      screenshotFocusPanels: true,
      sameStyle: { stops: 3, selectors: ['#link-pricing', '#link-contact'] },
      focusStyleRules: [
        expect.objectContaining({ selector: 'nav a:focus', removesOutline: true, focusRule: true }),
      ],
    });
    expect(f.message).toContain('2 more controls with the same focus style look the same');
    expect(f.message).toContain('The outline is removed by `nav a:focus { outline: none }`');
    expect(summary(findings)).toEqual(['keyboard/focus-not-visible [violation] #link-home']);
  });

  it('reports each failing focus style once, after sixty links (#192 item 4)', async () => {
    const findings = await scan('keyboard/focus-style-groups.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#footer-about',
    });
    expect(f.tier).toBe('violation');
    expect(f.evidence.data).toMatchObject({
      sameStyle: {
        stops: 4,
        selectors: ['#footer-privacy', '#footer-terms', '#footer-contact'],
      },
      // The topic links share one visible style: two were measured, the rest skipped.
      unmeasuredStops: { sameStyle: 54, budget: 0 },
    });
    expect(summary(findings)).toEqual(['keyboard/focus-not-visible [violation] #footer-about']);
  });

  it('finds focus styles on hover only and outlines clipped by the card', async () => {
    const findings = await scan('keyboard/focus-visible-patterns.html');
    expect(summary(findings)).toEqual([
      'keyboard/focus-not-visible [violation] #chip-waterproof',
      'keyboard/focus-not-visible [violation] #card-ridge',
    ]);
    const chip = expectFinding(findings, { selector: '#chip-waterproof' });
    expect(chip.message).toContain('`.chip:focus { outline: none }`');
  });

  it('asks about focus rings that disappear with forced colors emulated (#192)', async () => {
    const fx = await harness.open('keyboard/focus-not-visible-forced-colors.html');
    const seen: { reason: string; ruleId?: string }[] = [];
    const findings = await createKeyboardEngine().run({
      ...fx.ctx,
      reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
    });
    // The emulation is switched off again: the page renders in normal colors after the scan.
    const forcedAfter = await fx.page.evaluate(
      () => window.matchMedia('(forced-colors: active)').matches,
    );
    await fx.close();
    expect(forcedAfter).toBe(false);
    expect(summary(findings).sort()).toEqual([
      'keyboard/focus-not-visible-forced-colors [needs-review] #nav-profile',
      'keyboard/focus-not-visible-forced-colors [needs-review] #save',
    ]);
    const save = expectFinding(findings, { selector: '#save' });
    expect(save.question?.endsWith('?')).toBe(true);
    expect(save.message).toContain('a box shadow');
    expect(save.evidence.data).toMatchObject({
      forcedColors: 'active',
      indicatorCss: { outline: false, shadow: true },
      sameStyle: { stops: 3, selectors: ['#preview', '#discard'] },
    });
    const nav = expectFinding(findings, { selector: '#nav-profile' });
    expect(nav.message).toContain('a background color');
    // The headless browser applied the emulation, and the cap wasn't reached.
    expect(seen.filter((r) => r.ruleId === 'keyboard/focus-not-visible-forced-colors')).toEqual([]);
  });

  it('turns the forced colors check off with keyboard.focusVisibleForcedColorsMaxStops: 0', async () => {
    const fx = await harness.open('keyboard/focus-not-visible-forced-colors.html', {
      config: { keyboard: { focusVisibleForcedColorsMaxStops: 0 } },
    });
    const findings = await createKeyboardEngine().run(fx.ctx);
    await fx.close();
    expectNoFinding(findings, { ruleId: 'keyboard/focus-not-visible-forced-colors' });
  });

  it('reports the forced colors check capped when more styles need it than the cap allows', async () => {
    const fx = await harness.open('keyboard/focus-not-visible-forced-colors.html', {
      config: { keyboard: { focusVisibleForcedColorsMaxStops: 1 } },
    });
    const seen: { reason: string; ruleId?: string }[] = [];
    const findings = await createKeyboardEngine().run({
      ...fx.ctx,
      reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
    });
    await fx.close();
    expect(
      findings.filter((f) => f.ruleId === 'keyboard/focus-not-visible-forced-colors'),
    ).toHaveLength(1);
    expect(seen).toContainEqual({
      reason: 'cap',
      ruleId: 'keyboard/focus-not-visible-forced-colors',
    });
  });

  it('finds items arrow keys move to inside widgets that show no focus (#192)', async () => {
    const findings = await scan('keyboard/focus-visible-widgets.html');
    const tab = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#tab-team',
    });
    expect(tab.tier).toBe('likely');
    expect(tab.evidence.data).toMatchObject({
      composite: 'roving',
      key: 'ArrowRight',
      next: '#tab-business',
    });
    const option = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#size-42',
    });
    expect(option.tier).toBe('likely');
    expect(option.evidence.data).toMatchObject({
      composite: 'activedescendant',
      key: 'ArrowDown',
      widget: '#size-list',
      next: '#size-43',
    });
    expect(summary(findings)).toEqual([
      'keyboard/focus-not-visible [likely] #tab-team',
      'keyboard/focus-not-visible [likely] #size-42',
    ]);
  });

  it('measures a faint focus outline against the colors next to it (#194)', async () => {
    const findings = await scan('keyboard/focus-low-contrast.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-indicator-contrast',
      selector: '#link-home',
    });
    expect(f.tier).toBe('likely');
    expect(f.wcag).toEqual(['1.4.11']);
    expect(f.evidence.data).toMatchObject({ ringColor: '#dddddd', outsideColor: '#ffffff' });
    // The measured ring replaces the "Can you see where focus is?" question.
    expectNoFinding(findings, { ruleId: 'keyboard/focus-not-visible' });
    expectNoFinding(findings, { tier: 'violation' });
  });

  it('reports focus rings under 3:1 against both adjacent colors, once per style (#194)', async () => {
    const findings = await scan('keyboard/focus-ring-contrast.html');
    const buttons = expectFinding(findings, {
      ruleId: 'keyboard/focus-indicator-contrast',
      selector: '#save-trip',
    });
    expect(buttons.tier).toBe('likely');
    expect(buttons.evidence.data).toMatchObject({
      ringColor: '#cccccc',
      sameStyle: { stops: 2, selectors: ['#share-trip'] },
    });
    const band = expectFinding(findings, {
      ruleId: 'keyboard/focus-indicator-contrast',
      selector: '#band-days',
    });
    expect(band.evidence.data).toMatchObject({ ringColor: '#3d3d3d', outsideColor: '#1a1a1a' });
    // A focus style that lightens the border is a big change, but a faint ring.
    const field = expectFinding(findings, {
      ruleId: 'keyboard/focus-indicator-contrast',
      selector: '#trip-name',
    });
    expect(field.evidence.data).toMatchObject({ ringColor: '#cfcfcf' });
    expectNoFinding(findings, { ruleId: 'keyboard/focus-not-visible' });
  });

  it("leaves the browser's own focus ring on a small dot alone (#194)", async () => {
    // Chrome paints its ring over the dot's dark border: a small change from the unfocused
    // color, but the ring has plenty of contrast with the page, and its colors are the browser's.
    const findings = await scan('visual/target-size-carousel-dots.html');
    expectNoFinding(findings, { ruleId: 'keyboard/focus-indicator-contrast' });
  });

  it('asks for review when the focus style only moves the label (border swap)', async () => {
    const findings = await scan('keyboard/focus-shift-only.html');
    const f = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#search',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toEqual(['2.4.7']);
    expect(f.evidence.data).toMatchObject({ onlyShift: true });
    expect(summary(findings)).toEqual(['keyboard/focus-not-visible [needs-review] #search']);
  });

  it('reports focus that lands on something nobody can see, once per element', async () => {
    const findings = await scan('keyboard/focus-invisible-stop.html');
    const skip = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#skip',
    });
    expect(skip.tier).toBe('likely');
    expect(skip.evidence.data).toMatchObject({ hidden: 'clipped', viewportChangedPixels: 0 });
    // The drawer's links share a style: one finding lists them all (#192 item 4).
    const drawer = expectFinding(findings, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#drawer-home',
    });
    expect(drawer.tier).toBe('likely');
    expect(drawer.evidence.data).toMatchObject({
      hidden: 'off-screen',
      sameStyle: { stops: 3, selectors: ['#drawer-shop', '#drawer-contact'] },
    });
    // One element, one finding: the skip link works, so no skip-link rule reports it as well.
    // The four stops in a row are also one finding about order (2.4.3 only, #196).
    expect(summary(findings)).toEqual([
      'keyboard/focus-not-visible [likely] #skip',
      'keyboard/focus-not-visible [likely] #drawer-home',
      'keyboard/focus-invisible-run [likely] #skip',
    ]);
  });

  it('reports a run of stops nobody can see once, about order (#196)', async () => {
    const findings = await scan('keyboard/focus-invisible-run.html');
    const run = expectFinding(findings, {
      ruleId: 'keyboard/focus-invisible-run',
      selector: '#drawer-home',
    });
    expect(run.tier).toBe('likely');
    expect(run.wcag).toEqual(['2.4.3']);
    expect(run.evidence.data).toMatchObject({
      stops: [
        { selector: '#drawer-home', hidden: 'off-screen' },
        { selector: '#drawer-gallery', hidden: 'off-screen' },
        { selector: '#drawer-contact', hidden: 'off-screen' },
      ],
    });
    expect(summary(findings)).toEqual([
      'keyboard/focus-not-visible [likely] #drawer-home',
      'keyboard/focus-invisible-run [likely] #drawer-home',
    ]);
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

  describe('traps made by putting focus back a moment later (#142, W3C ACT 80af7b)', () => {
    it('finds the field whose blur handler refocuses it', async () => {
      const findings = await scan('keyboard/keyboard-trap-refocus.html');
      expect(summary(findings)).toEqual(['keyboard/keyboard-trap [violation] #postcode']);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/keyboard-trap',
        selector: '#postcode',
      });
      expect(f.evidence.data).toMatchObject({ escapedBackward: false, escapedAfterEscape: false });
    });

    it('finds it when the trapping control is the first on the page', async () => {
      const findings = await scan('keyboard/keyboard-trap-refocus-first.html');
      expect(summary(findings)).toEqual(['keyboard/keyboard-trap [violation] #answer-a']);
    });

    it('goes on past the trap and checks the rest of the page (#196)', async () => {
      const findings = await scan('keyboard/keyboard-trap-then-hidden-focus.html');
      expect(summary(findings)).toEqual([
        'keyboard/keyboard-trap [violation] #gift-code',
        'keyboard/focus-not-visible [violation] #balance',
      ]);
    });

    it('walks past the trap to the first element after it, by script, then with Tab', async () => {
      const { page } = (await harness.open('keyboard/keyboard-trap-refocus.html')).ctx;
      await ensureHelpers(page);
      const walk = await walkFocus(page, {
        maxStops: 20,
        afterCycle: async () => '#help',
      });
      expect(walk.resumed).toMatchObject({ target: '#help' });
      expect(walk.end).toBe('wrapped');
      expect(walk.stops.map((s) => s.selector).slice(walk.resumed?.at)).toEqual(['#help']);
    });

    it('reports no trap when Shift+Tab can still leave (a forward-only loop)', async () => {
      // Tab from the first or second button always lands back on the first, so the rest can't
      // be reached going forward, but Shift+Tab from the first leaves the page and comes back in
      // at the end. SC 2.1.2 asks for a way out, not for both directions.
      const fx = await harness.open('blank.html');
      await fx.page.setContent(`<main>
        <button id="one" onblur="setTimeout(() => document.getElementById('two').focus(), 10)">One</button>
        <button id="two" onblur="setTimeout(() => document.getElementById('one').focus(), 10)">Two</button>
        <button id="three">Three</button>
        <a id="four" href="#four">Four</a>
      </main>`);
      const findings = await createKeyboardEngine().run(fx.ctx);
      expectNoFinding(findings, { ruleId: 'keyboard/keyboard-trap' });
    });
  });

  describe('frames taken out of the Tab order (#133, W3C ACT akn7bn)', () => {
    it('reports the frame with tabindex="-1" whose page has controls', async () => {
      const findings = await scan('keyboard/iframe-excluded-from-tab-order.html');
      expect(summary(findings)).toEqual([
        'keyboard/iframe-excluded-from-tab-order [violation] #branch-map',
      ]);
      const f = expectFinding(findings, {
        ruleId: 'keyboard/iframe-excluded-from-tab-order',
        selector: '#branch-map',
      });
      expect(f.target.name).toBe('Map of branches');
      expect(f.evidence.data).toMatchObject({ tabIndex: -1, tabbableInFrame: 4 });
      expect(f.message).toContain('button "Zoom in"');
    });

    it('reads a same-origin frame loaded with src', async () => {
      const fx = await harness.open('blank.html');
      const src = await harness.baseUrl();
      await fx.page.setContent(
        `<p><a href="#a">Before</a></p><iframe id="f" title="Embedded form" tabindex="-1" src="${src}keyboard/ok.html" style="width:400px;height:200px"></iframe>`,
      );
      await fx.page.waitForLoadState('load');
      const findings = await createKeyboardEngine().run(fx.ctx);
      expectFinding(findings, {
        ruleId: 'keyboard/iframe-excluded-from-tab-order',
        selector: '#f',
      });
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

    it('reports nothing once the walk goes on past a trap and reaches the rest of the page (#196)', async () => {
      expect(await reports('keyboard/keyboard-trap.html')).toEqual([]);
      expect(await reports('keyboard/keyboard-trap-refocus.html')).toEqual([]);
    });

    it('reports nothing in the dialog state of a modal that keeps focus inside on purpose', async () => {
      const fx = await harness.open(
        'keyboard/keyboard-trap-modal-ok.html',
        dialogState('#open-seats'),
      );
      const seen: { reason: string; ruleId?: string }[] = [];
      await createKeyboardEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
      });
      expect(seen).toEqual([]);
    });

    it('reports nothing when the walk wraps out of the page', async () => {
      expect(await reports('keyboard/ok.html')).toEqual([]);
    });

    // The state explorer opens these panels as disclosures (no dialog role). Tab loops inside the
    // panel the state opened and Escape closes it, so the walk ends at the loop with no gap: the
    // page behind is walked in the default state (#196).
    it.each([
      [
        'keyboard/overlay-beside-trigger-ok.html',
        'disclosure:open#photo-viewer',
        ['#photo-viewer'],
      ],
      // Opening the viewer scrolls the page, so the promo bar shows too, first in the page.
      [
        'keyboard/overlay-focus-not-contained-ok.html',
        'disclosure:open#promo',
        ['#promo', '#photo-viewer'],
      ],
    ])('reports nothing for %s in %s', async (path, state, contentSelectors) => {
      const fx = await harness.open(path, {
        state,
        stateMeta: {
          kind: 'disclosure',
          triggerSelector: '#view-photo',
          contentSelectors,
          replay: async (p: Page) => {
            await p.click('#view-photo');
          },
        },
      });
      const seen: { reason: string; ruleId?: string }[] = [];
      const findings = await createKeyboardEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
      });
      expect(seen).toEqual([]);
      expect(summary(findings)).toEqual([]);
    });

    it('reports nothing when Tab steps through a video player’s own controls', async () => {
      expect(await reports('wcag/1-2-2-captions-ok.html')).toEqual([]);
    });

    it('reports nothing for two instances of one web component (#82)', async () => {
      expect(await reports('keyboard/shadow-dom-components-ok.html')).toEqual([]);
    });

    it.each([
      'keyboard/modal-contained-ok.html',
      'keyboard/modal-focus-listener-trap-ok.html',
      'static/aria-hidden-focus-sentinel-ok.html',
    ])(
      'reports nothing when an open aria-modal dialog keeps Tab inside on load: %s (#196)',
      async (path) => {
        expect(await reports(path)).toEqual([]);
      },
    );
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

    it('puts the Tab presses to get past the block in the evidence (#206)', async () => {
      const f = expectFinding(await scan('keyboard/skip-link-missing.html'), {
        ruleId: 'keyboard/skip-link-missing',
        selector: '#site-header',
      });
      const count = f.evidence.data?.['leadingNavStops'] as number;
      expect(f.evidence.data?.['tabPresses']).toEqual({
        withoutSkip: count + 1,
        withSkip: null,
        enter: 0,
      });
      expect(f.message).toContain(`${count + 1} Tab presses`);
    });

    it('records the Tab presses with and without the skip links in the pass', async () => {
      const { passes } = await scanWithPasses('keyboard/skip-link-late-ok.html');
      expect(passes).toHaveLength(1);
      expect(passes[0]?.evidence?.data).toMatchObject({
        mechanism: 'skip-link',
        skipLinks: [{ href: '#content' }],
        tabPresses: { withSkip: 2, enter: 1 },
      });
    });

    it('asks about a skip link that comes after more than five stops (#206)', async () => {
      const { findings, passes } = await scanWithPasses('keyboard/skip-link-late.html');
      const f = expectFinding(findings, { ruleId: 'keyboard/skip-link-late', selector: '#skip' });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ stopsBefore: 7 });
      // One question about the block, not two.
      expect(summary(findings)).toEqual(['keyboard/skip-link-late [needs-review] #skip']);
      expect(passes).toEqual([]);
    });

    it('does not count a main landmark that holds the menu (#206)', async () => {
      const { findings } = await scanWithPasses('keyboard/skip-link-missing-main-wraps-nav.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/skip-link-missing',
        selector: '#site-header',
      });
      expect(f.evidence.data).toMatchObject({
        hasMainLandmark: true,
        hasMainLandmarkAfterBlock: false,
      });
      expect(summary(findings)).toEqual(['keyboard/skip-link-missing [needs-review] #site-header']);
    });

    it('presses a button that hides the menu and records the pass it verified (SCR28)', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-missing-toggle-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([
        expect.objectContaining({ ruleId: 'keyboard/skip-link-missing', selector: 'html' }),
      ]);
      expect(passes[0]?.evidence?.data).toMatchObject({
        mechanism: 'toggle',
        toggle: '#menu-toggle',
        collapsedStops: 7,
      });
    });

    it('steps over another button between the hide-menu button and the menu (ACT 3e12e1)', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-missing-toggle-between-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([
        expect.objectContaining({ ruleId: 'keyboard/skip-link-missing', selector: 'html' }),
      ]);
      expect(passes[0]?.evidence?.data).toMatchObject({
        mechanism: 'toggle',
        toggle: '#menu-toggle',
        collapsedStops: 7,
      });
    });

    it('leaves the page as it loaded after pressing the toggle', async () => {
      const fx = await harness.open('keyboard/skip-link-missing-toggle-ok.html');
      await createKeyboardEngine().run(fx.ctx);
      const state = await fx.page.evaluate(() => ({
        hidden: (document.getElementById('site-menu') as HTMLElement).hidden,
        expanded: document.getElementById('menu-toggle')?.getAttribute('aria-expanded'),
      }));
      await fx.close();
      expect(state).toEqual({ hidden: false, expanded: 'true' });
    });

    it('still asks when the hide-menu button leaves the links in the Tab order', async () => {
      const { findings, passes } = await scanWithPasses('keyboard/skip-link-missing-toggle.html');
      expect(summary(findings)).toEqual(['keyboard/skip-link-missing [needs-review] #site-header']);
      expect(passes).toEqual([]);
    });

    it('records a pass when the content comes before the menu (ACT cf77f2)', async () => {
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-missing-content-first-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes).toEqual([
        expect.objectContaining({ ruleId: 'keyboard/skip-link-missing', selector: 'html' }),
      ]);
      expect(passes[0]?.evidence?.data).toMatchObject({ mechanism: 'content-first' });
    });

    it('recognizes skip links in other languages (#206)', async () => {
      const broken = expectFinding(await scan('keyboard/skip-link-broken-translated.html'), {
        ruleId: 'keyboard/skip-link-broken',
        selector: '#skip-link',
      });
      expect(broken.tier).toBe('violation');
      const { findings, passes } = await scanWithPasses(
        'keyboard/skip-link-broken-translated-ok.html',
      );
      expect(summary(findings)).toEqual([]);
      expect(passes[0]?.evidence?.data).toMatchObject({ skipLinks: [{ href: '#contenu' }] });
    });

    it('finds nothing to bypass behind a closed menu button on a small screen', async () => {
      const fx = await harness.open('keyboard/skip-link-missing-hamburger-ok.html', {
        viewport: VIEWPORTS.mobile,
      });
      const findings = await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      expect(summary(findings)).toEqual([]);
    });
  });

  describe('overlay states (stateMeta from the state explorer)', () => {
    it('reports nothing about overlays in the default state', async () => {
      for (const path of [
        'keyboard/escape-does-not-close.html',
        'keyboard/escape-does-not-close-menu.html',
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
      const out = expectFinding(findings, {
        ruleId: 'keyboard/overlay-focus-not-contained',
        selector: '#settings-dialog',
      });
      expect(out.tier).toBe('likely');
      expect(out.evidence.data).toMatchObject({ modal: 'aria', key: 'Tab' });
      expectNoFinding(findings, { tier: 'violation' });
    });

    it('finds a modal dialog that lets Tab out to the page behind it (#196)', async () => {
      const findings = await scan(
        'keyboard/overlay-focus-not-contained-dialog.html',
        dialogState('#open-address'),
      );
      const f = expectFinding(findings, {
        ruleId: 'keyboard/overlay-focus-not-contained',
        selector: '#address-dialog',
      });
      expect(f.tier).toBe('likely');
      expect(f.question).toBeUndefined();
      expect(f.evidence.data).toMatchObject({
        modal: 'aria',
        key: 'Tab',
        escapedTo: '#open-address',
      });
      expect(summary(findings)).toEqual([
        'keyboard/overlay-focus-not-contained [likely] #address-dialog',
      ]);
    });

    it('asks about a dialog that ignores Escape and has no close button', async () => {
      const findings = await scan(
        'keyboard/escape-does-not-close.html',
        dialogState('#open-filters'),
      );
      // Its dialog also lets Tab out (#196).
      expect(summary(findings)).toEqual([
        'keyboard/escape-does-not-close [needs-review] #filters-dialog',
        'keyboard/overlay-focus-not-contained [likely] #filters-dialog',
      ]);
      const f = expectFinding(findings, { ruleId: 'keyboard/escape-does-not-close' });
      expect(f.evidence.data).toMatchObject({ closeControl: null, closeButton: false });
      expect(f.question).toMatch(/another obvious keyboard way to close it/);
    });

    it('only asks about Escape when Tab reaches a Close button that works (2026-12-21)', async () => {
      const findings = await scan('states/modal-focus.html', dialogState('#open-settings'));
      const f = expectFinding(findings, {
        ruleId: 'keyboard/escape-does-not-close',
        selector: '#settings-dialog',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({
        closeControl: '#close-settings',
        closeControlTabbable: true,
        closeButton: true,
      });
      expect(f.question).toContain('`#close-settings`');
      expect(f.question?.endsWith('?')).toBe(true);
    });

    it('asks about a dropdown drawn over the page that ignores Escape', async () => {
      const findings = await scan(
        'keyboard/escape-does-not-close-menu.html',
        menuState('#account-toggle'),
      );
      const f = expectFinding(findings, {
        ruleId: 'keyboard/escape-does-not-close',
        selector: '#account-menu',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ kind: 'menu' });
    });

    it('finds focus not returned after Escape closes the dialog', async () => {
      const findings = await scan('keyboard/focus-not-returned.html', dialogState('#open-share'));
      expect(summary(findings)).toEqual([
        'keyboard/focus-not-returned [likely] #share-dialog',
        'keyboard/overlay-focus-not-contained [likely] #share-dialog',
      ]);
    });

    it('finds a dialog that does not take focus', async () => {
      const findings = await scan(
        'keyboard/overlay-focus-not-moved.html',
        dialogState('#open-help'),
      );
      expect(summary(findings)).toEqual([
        'keyboard/overlay-focus-not-moved [likely] #help-dialog',
        'keyboard/overlay-focus-not-contained [likely] #help-dialog',
      ]);
    });
  });

  describe('overlays without a dialog role, recognized by behaviour (#132)', () => {
    it('reports a fixed panel that leaves focus behind and closes only with the mouse', async () => {
      const fx = await harness.open('keyboard/overlay-without-role.html');
      const findings = await createKeyboardEngine().run(fx.ctx);
      const moved = expectFinding(findings, {
        ruleId: 'keyboard/overlay-focus-not-moved',
        selector: '#map-panel',
      });
      expect(moved.tier).toBe('needs-review');
      expect(moved.question).toBeTruthy();
      expect(moved.evidence.data).toMatchObject({
        trigger: '#show-map',
        detectedBy: 'behavior',
        position: 'fixed',
        activeAfterOpen: '#show-map',
      });
      const close = expectFinding(findings, {
        ruleId: 'keyboard/click-not-focusable',
        selector: '#close-map',
      });
      expect(close.tier).toBe('likely');
      expect(summary(findings)).toEqual([
        'keyboard/overlay-focus-not-moved [needs-review] #map-panel',
        'keyboard/click-not-focusable [likely] #close-map',
      ]);
      // The page is left as it was loaded: the panel is closed again.
      expect(await fx.page.locator('#map-panel').isVisible()).toBe(false);
    });

    it('reports focus leaving an open fixed panel for the page behind it', async () => {
      const findings = await scan('keyboard/overlay-focus-not-contained.html');
      const f = expectFinding(findings, {
        ruleId: 'keyboard/overlay-focus-not-contained',
        selector: '#photo-viewer',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.wcag).toEqual(['2.4.3']);
      expect(f.evidence.data).toMatchObject({ trigger: '#view-photo', detectedBy: 'behavior' });
      expect(summary(findings)).toEqual([
        'keyboard/overlay-focus-not-contained [needs-review] #photo-viewer',
      ]);
    });

    it('leaves the page as it was loaded', async () => {
      const fx = await harness.open('keyboard/overlay-focus-not-contained.html');
      await createKeyboardEngine().run(fx.ctx);
      expect(await fx.page.locator('#photo-viewer').isVisible()).toBe(false);
    });

    it('finds a declared dialog once: in its dialog state, never by the probe', async () => {
      expect(summary(await scan('keyboard/overlay-focus-not-moved.html'))).toEqual([]);
      expect(
        summary(await scan('keyboard/overlay-focus-not-moved.html', dialogState('#open-help'))),
      ).toEqual([
        'keyboard/overlay-focus-not-moved [likely] #help-dialog',
        'keyboard/overlay-focus-not-contained [likely] #help-dialog',
      ]);
    });

    it('never sends data, leaves the page or keeps a written setting while probing', async () => {
      const fx = await harness.open('keyboard/overlay-focus-not-contained-ok.html');
      const sent: string[] = [];
      fx.page.on('request', (r) => {
        if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
      });
      const finished: string[] = [];
      fx.page.on('requestfinished', (r) => {
        if (r.method() !== 'GET') finished.push(r.url());
      });
      await fx.page.evaluate(() => localStorage.setItem('kept', 'yes'));
      const findings = await createKeyboardEngine().run(fx.ctx);
      expect(summary(findings)).toEqual([]);
      // "Load more photos" was pressed (its POST was started), but nothing reached the server, and
      // the setting it stored was put back.
      expect(sent.some((s) => s.startsWith('POST'))).toBe(true);
      expect(finished).toEqual([]);
      expect(fx.page.url()).toContain('keyboard/overlay-focus-not-contained-ok.html');
      expect(
        await fx.page.evaluate(() => [
          localStorage.getItem('kept'),
          localStorage.getItem('photos-page'),
        ]),
      ).toEqual(['yes', null]);
    });
  });

  describe('content shown only on hover (#193, GDS tooltips)', () => {
    it('reports a CSS hint next to a field label and a Bootstrap-style tooltip on a span', async () => {
      const findings = await scan('keyboard/hover-only-content.html');
      const hint = expectFinding(findings, {
        ruleId: 'keyboard/hover-only-content',
        selector: '#licence-hint',
      });
      expect(hint.tier).toBe('likely');
      expect(hint.evidence.data).toMatchObject({
        keyboardTarget: 'label-control',
        focused: '#licence',
        shownOnFocus: false,
      });
      expect(hint.message).toContain('section 5');
      const tip = expectFinding(findings, {
        ruleId: 'keyboard/hover-only-content',
        selector: '#cpz-term',
      });
      expect(tip.tier).toBe('likely');
      expect(tip.evidence.data).toMatchObject({ keyboardTarget: 'none', source: 'data-attr' });
    });

    it('leaves submenus of links to hover-link-unreachable', async () => {
      expectNoFinding(await scan('keyboard/hover-link-unreachable.html'), {
        ruleId: 'keyboard/hover-only-content',
      });
    });

    it('samples copies of one tooltip component and finishes the page in time', async () => {
      const fx = await harness.open('visual/hover-content-many-icons.html');
      const seen: { reason: string; ruleId?: string }[] = [];
      const findings = await createKeyboardEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) => seen.push({ reason, ...options }),
      });
      await fx.close();
      expect(seen).not.toContainEqual({
        reason: 'time-budget',
        ruleId: 'keyboard/hover-only-content',
      });
      // Every tooltip there opens on focus too (its barrier is 1.4.13, engine-visual's).
      expectNoFinding(findings, { ruleId: 'keyboard/hover-only-content' });
    });

    it('reads tooltips drawn with CSS generated content from the stylesheets', async () => {
      const findings = await scan('keyboard/hover-only-content-css.html');
      const status = expectFinding(findings, {
        ruleId: 'keyboard/hover-only-content',
        selector: '#draft-status',
      });
      expect(status.tier).toBe('likely');
      expect(status.evidence.data).toMatchObject({
        source: 'css-generated-content',
        keyboardTarget: 'none',
        shownOnFocus: false,
        shownText: 'Saved 2 hours ago. Drafts are deleted after 28 days.',
      });
      const del = expectFinding(findings, {
        ruleId: 'keyboard/hover-only-content',
        selector: '#delete-draft',
      });
      expect(del.tier).toBe('likely');
      expect(del.evidence.data).toMatchObject({
        source: 'css-generated-content',
        keyboardTarget: 'self',
        focused: '#delete-draft',
        shownOnFocus: false,
      });
      expect(del.message).toContain("You can't undo this.");
    });

    it('does nothing with keyboard.maxHoverContentProbes: 0', async () => {
      const fx = await harness.open('keyboard/hover-only-content.html', {
        config: { keyboard: { maxHoverContentProbes: 0 } },
      });
      const findings = await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      expectNoFinding(findings, { ruleId: 'keyboard/hover-only-content' });
    });
  });

  describe('text kept in title tooltips the keyboard cannot reach (#193)', () => {
    it('asks about titles whose words are nowhere on screen', async () => {
      const findings = await scan('keyboard/title-only-content.html');
      const fee = expectFinding(findings, {
        ruleId: 'keyboard/title-only-content',
        selector: '#fee-note',
      });
      expect(fee.tier).toBe('needs-review');
      expect(fee.question?.endsWith('?')).toBe(true);
      expect(fee.evidence.data).toMatchObject({
        title: 'The fee is waived if you hold a Blue Badge.',
        sameTitle: 1,
      });
      expectFinding(findings, { ruleId: 'keyboard/title-only-content', selector: '#zone-badge' });
    });

    it('leaves a close control in a hidden panel alone', async () => {
      expectNoFinding(await scan('keyboard/overlay-without-role.html'), {
        ruleId: 'keyboard/title-only-content',
      });
    });
  });

  describe('mouse-only handlers the listener read missed (#193, F54)', () => {
    it('clicks elements a delegated document handler reacts to and reports them', async () => {
      const findings = await scan('keyboard/click-not-focusable-delegated.html');
      for (const selector of ['#thumb-garden', '#thumb-kitchen']) {
        const f = expectFinding(findings, { ruleId: 'keyboard/click-not-focusable', selector });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          clickListener: false,
          pointerCursor: false,
          delegatedSelector: '.thumb',
          clickChanged: 'shows new content',
        });
      }
    });

    it('reports double-click-only actions on text and on a focusable item', async () => {
      const findings = await scan('keyboard/double-click-only.html');
      for (const selector of ['#todo-text-1', '#todo-text-2']) {
        const f = expectFinding(findings, { ruleId: 'keyboard/double-click-only', selector });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          delegatedSelector: '.todo-text',
          focusTarget: null,
        });
      }
      const file = expectFinding(findings, {
        ruleId: 'keyboard/double-click-only',
        selector: '#file-report',
      });
      expect(file.tier).toBe('likely');
      expect(file.evidence.data).toMatchObject({
        focusTarget: '#file-report',
        keys: [
          { key: 'Enter', result: 'none' },
          { key: 'F2', result: 'none' },
          { key: 'Space', result: 'none' },
        ],
      });
    });

    it('does nothing with keyboard.maxPointerProbes: 0', async () => {
      const fx = await harness.open('keyboard/double-click-only.html', {
        config: { keyboard: { maxPointerProbes: 0 } },
      });
      const findings = await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      expectNoFinding(findings, { ruleId: 'keyboard/double-click-only' });
    });
  });

  describe('scrolling boxes the browser puts in the Tab order (#193)', () => {
    const passesOf = async (path: string) => {
      const fx = await harness.open(path);
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      await createKeyboardEngine().run(fx.ctx);
      await fx.close();
      return passes.filter((p) => p.ruleId === 'keyboard/scroll-region-reached');
    };

    it('records that Tab reached the terms box and Down Arrow scrolled it', async () => {
      const passes = await passesOf('static/scroll-region-not-focusable.html');
      expect(passes).toEqual([expect.objectContaining({ selector: '#terms', wcag: ['2.1.1'] })]);
      expect(passes[0]?.evidence?.data).toMatchObject({ reachedBy: 'browser', key: 'ArrowDown' });
    });

    it('records nothing for a box with its own tabindex', async () => {
      expect(await passesOf('static/scrollable-region-focusable-ok.html')).toEqual([]);
    });
  });
});
