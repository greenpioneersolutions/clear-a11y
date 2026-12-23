import { createPageContext, launchBrowser, VIEWPORTS } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';
import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { createStaticEngine } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scan = async (path: string) => createStaticEngine().run((await harness.open(path)).ctx);

describe('engine-static (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await scan('blank.html')).toEqual([]);
  });

  it('finds the missing alt text', async () => {
    const f = expectFinding(await scan('static/img-missing-alt.html'), {
      ruleId: 'static/image-alt',
      selector: '#hero',
    });
    expect(f.tier).toBe('violation');
    expect(f.evidence.screenshot).toMatch(/^memory:/);
  });

  it('runs axe-core inside same-origin frames and names targets through the frame', async () => {
    const f = expectFinding(await scan('static/image-alt-in-frame.html'), {
      ruleId: 'static/image-alt',
      selector: '#gallery-frame >>> #side-view',
    });
    expect(f.tier).toBe('violation');
    expect(f.wcag).toEqual(['1.1.1']);
    expect(await scan('static/image-alt-in-frame-ok.html')).toEqual([]);
  });

  it("leaves out frames' own bypass questions and axe's frame-focusable-content", async () => {
    // engine-keyboard reports frames taken out of the Tab order; axe's rule would also flag the
    // hidden and faded frames on the correct-pattern page.
    expectNoFinding(await scan('keyboard/iframe-excluded-from-tab-order-ok.html'), {
      tier: 'violation',
    });
    const seeded = await scan('keyboard/iframe-excluded-from-tab-order.html');
    expectNoFinding(seeded, { ruleId: 'static/frame-focusable-content' });
    expectNoFinding(seeded, { ruleId: 'static/target-size' });
    expect(
      seeded.filter((f) => f.ruleId === 'static/bypass' && f.target.selector.includes('>>>')),
    ).toEqual([]);
  });

  it('accepts a placeholder as a name (a known axe gap other layers must cover)', async () => {
    expectNoFinding(await scan('static/form-missing-label.html'), { selector: '#email' });
  });

  it('finds low contrast, missing lang and nameless buttons', async () => {
    expectFinding(await scan('static/low-contrast.html'), {
      ruleId: 'static/color-contrast',
      selector: '#fine-print',
    });
    expectFinding(await scan('static/missing-lang.html'), { wcag: '3.1.1', selector: 'html' });
    expectFinding(await scan('static/button-no-name.html'), {
      wcag: '4.1.2',
      selector: '#close-notice',
    });
  });

  it('finds a viewport that blocks zoom with a value axe does not read (#140)', async () => {
    const f = expectFinding(await scan('static/meta-viewport-zoom-blocked.html'), {
      ruleId: 'static/meta-viewport-zoom-blocked',
    });
    expect(f.tier).toBe('violation');
    expect(f.target.selector).toContain('meta');
    expect(await scan('static/meta-viewport-zoom-blocked-ok.html')).toEqual([]);
  });

  it('still runs on a page with a strict Content-Security-Policy', async () => {
    expectFinding(await scan('static/strict-csp.html'), {
      ruleId: 'static/image-alt',
      selector: '#gallery-photo',
    });
  });

  it("runs under a strict CSP in a context without bypassCSP (a Playwright test's page)", async () => {
    const session = await launchBrowser();
    try {
      const context = await session.browser.newContext();
      const page = await context.newPage();
      const url = new URL('static/strict-csp.html', await harness.baseUrl()).href;
      await page.goto(url);
      const ctx = createPageContext({
        page,
        url,
        viewport: VIEWPORTS.desktop,
        config: resolveConfig({ output: { screenshots: false } }),
      });
      expectFinding(await createStaticEngine().run(ctx), {
        ruleId: 'static/image-alt',
        selector: '#gallery-photo',
      });
    } finally {
      await session.close();
    }
  });

  it('settles frames that share a name from what they load (ACT 4b1c6c, #189)', async () => {
    const named = expectFinding(await scan('static/frame-same-name-different-content.html'), {
      ruleId: 'static/frame-same-name-different-content',
      selector: '#shop-map-frame',
    });
    expect(named.tier).toBe('likely');
    const titled = await scan('static/frame-title-duplicate.html');
    const f = expectFinding(titled, {
      ruleId: 'static/frame-same-name-different-content',
      selector: '#shop-frame',
    });
    expect(f.evidence.data?.['alsoReportedBy']).toEqual(['static/frame-title-unique']);
    expectNoFinding(titled, { ruleId: 'static/frame-title-unique' });
    expect(await scan('static/frame-same-name-different-content-ok.html')).toEqual([]);
  });

  it('asks about a frame whose name names something other than the page in it (#189)', async () => {
    const f = expectFinding(await scan('static/frame-name-mismatch.html'), {
      ruleId: 'static/frame-name-mismatch',
      selector: '#shop-frame',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toEqual(['4.1.2']);
    expect(f.evidence.data?.['title']).toBe('Map: our shop at 12 Market Street');
    expect(f.question).toMatch(/\?$/);
    expect(await scan('static/frame-name-mismatch-ok.html')).toEqual([]);
    // Frames named after their maps, and frames that share a name, get no such question.
    for (const path of [
      'static/frame-title-ok.html',
      'static/frame-title-unique-ok.html',
      'static/frame-title-duplicate.html',
      'static/frame-same-name-different-content.html',
    ]) {
      expectNoFinding(await scan(path), { ruleId: 'static/frame-name-mismatch' });
    }
  });

  it('asks once about colors set in HTML without the other half of the pair (F24, #188)', async () => {
    const found = await scan('static/color-without-background.html');
    const f = expectFinding(found, {
      ruleId: 'static/color-without-background',
      selector: '#hours-note',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toEqual(['1.4.3', '1.4.8']);
    expect(f.evidence.data?.['count']).toBe(2);
    expect(f.question).toMatch(/\?$/);
    expect(found.filter((x) => x.ruleId === 'static/color-without-background')).toHaveLength(1);
    expect(await scan('static/color-without-background-ok.html')).toEqual([]);
    // Pages that set `body { color }` in CSS on the default white canvas get no such question.
    for (const path of ['static/color-contrast-ok.html', 'static/ok.html']) {
      expectNoFinding(await scan(path), { ruleId: 'static/color-without-background' });
    }
  });

  it('produces no violations on the correct-pattern page', async () => {
    expectNoFinding(await scan('static/ok.html'), { tier: 'violation' });
  });

  it('sets aside icon-font words and one-letter symbols in label-in-name results (#205)', async () => {
    expectNoFinding(await scan('at/label-in-name-rendered-ok.html'), {
      ruleId: 'static/label-content-name-mismatch',
    });
  });

  it('settles label-in-name results axe splits on spaces in Thai, Japanese and Chinese (#205)', async () => {
    expectNoFinding(await scan('voice/no-match-cjk-ok.html'), {
      ruleId: 'static/label-content-name-mismatch',
    });
    expectFinding(await scan('voice/no-match-thai.html'), {
      ruleId: 'static/label-content-name-mismatch',
      selector: '#home-th',
    });
  });

  it('reports nothing on the color-contrast page example (docs/rules/static/color-contrast.md)', async () => {
    expect(await scan('static/color-contrast-ok.html')).toEqual([]);
  });

  it("settles questions the state's own open popup causes (#255)", async () => {
    const path = 'states/context-change-on-input-custom-ok.html';
    // The combobox names a listbox that is on the page: no aria-controls question.
    expectNoFinding(await scan(path), {
      ruleId: 'static/aria-valid-attr-value',
      selector: '#region',
    });
    for (const [state, trigger] of [
      ['menu:open#region-list', '#region'],
      ['combobox:open#city-list', '#city-combobox'],
    ] as const) {
      const { ctx } = await harness.open(path, {
        state,
        stateMeta: { kind: 'menu', triggerSelector: trigger, replay: (p) => p.click(trigger) },
      });
      // The open listbox covers the stores and the size list: their contrast is measured in the
      // default state, so axe's overlap questions are dropped here.
      expectNoFinding(await createStaticEngine().run(ctx), { ruleId: 'static/color-contrast' });
    }
  });

  it("settles the overlap question about an open tooltip's own readable text, not low-contrast text (#188)", async () => {
    const open = (path: string) =>
      harness.open(path, {
        state: 'tooltip:open#password-help',
        stateMeta: {
          kind: 'tooltip',
          triggerSelector: '#password-help',
          replay: (p) => p.hover('#password-help'),
        },
      });
    // #fff on #1a1a1a over the paragraph below: the tip's own text is measured (17.4:1), and the
    // paragraph is only covered by the state's own tooltip (#255).
    const ok = await open('visual/hover-content-not-persistent-ok.html');
    expectNoFinding(await createStaticEngine().run(ok.ctx), { ruleId: 'static/color-contrast' });
    // #777 on #888 (about 1.3:1): the question stays.
    const low = await open('static/popup-text-low-contrast.html');
    const f = expectFinding(await createStaticEngine().run(low.ctx), {
      ruleId: 'static/color-contrast',
      selector: '#password-tip',
    });
    expect(['needs-review', 'violation']).toContain(f.tier);
  });

  it('measures SVG text against the solid colour behind it (#188)', async () => {
    // Dark labels on white and white labels on a dark box, and single digits: axe asks about
    // each, and each is measured and dropped.
    expectNoFinding(await scan('static/svg-text-contrast-ok.html'), {
      ruleId: 'static/color-contrast',
    });
    const low = await scan('static/svg-text-low-contrast.html');
    expectNoFinding(low, { ruleId: 'static/color-contrast', selector: '#step-label-dark' });
    const light = expectFinding(low, {
      ruleId: 'static/color-contrast',
      selector: '#step-label-light',
    });
    expect(light.tier).toBe('needs-review');
    expect(light.evidence.data?.['svgText']).toMatchObject({
      required: 4.5,
      background: 'rgb(255, 255, 255)',
    });
    const boxed = expectFinding(low, {
      ruleId: 'static/color-contrast',
      selector: '#step-label-boxed',
    });
    expect(boxed.evidence.data?.['svgText']).toMatchObject({ background: 'rgb(85, 85, 85)' });
    expect(Number((boxed.evidence.data?.['svgText'] as { ratio: number }).ratio)).toBeLessThan(2);
  });

  it('settles questions that patterns passing the ACT rules get (#187)', async () => {
    // Focus-trap sentinels (ACT 6cfa84), a header-only table (a25f45), autoplay with a stop
    // button (80f0bf), advert slots that share a name (4b1c6c) and text that starts out of view
    // in a scrolling table: axe asks about each, and each is settled from the page.
    for (const path of [
      'static/aria-hidden-focus-sentinel-ok.html',
      'static/th-has-data-cells-header-only-ok.html',
      'static/no-autoplay-audio-stop-button-ok.html',
      'static/frame-same-name-advert-ok.html',
      'static/color-contrast-scrolled-ok.html',
    ]) {
      expect(await scan(path), path).toEqual([]);
    }
    // The seeded barriers stay found: a hidden link that keeps focus, frames that share a name.
    const hidden = expectFinding(await scan('static/aria-hidden-focusable.html'), {
      ruleId: 'static/aria-hidden-focus',
    });
    expect(hidden.tier).toBe('violation');
    expectFinding(await scan('static/frame-same-name-different-content.html'), {
      ruleId: 'static/frame-same-name-different-content',
      selector: '#shop-map-frame',
    });
  });

  it('puts focus and scroll positions back after settling those questions', async () => {
    const { ctx } = await harness.open('static/color-contrast-scrolled-ok.html');
    await createStaticEngine().run(ctx);
    const scrolled = await ctx.page.evaluate(() => ({
      window: window.scrollX,
      region: document.querySelector('.table-wrap')!.scrollLeft,
    }));
    expect(scrolled).toEqual({ window: 0, region: 0 });
    const sentinels = await harness.open('static/aria-hidden-focus-sentinel-ok.html');
    await createStaticEngine().run(sentinels.ctx);
    expect(await sentinels.ctx.page.evaluate(() => document.activeElement === document.body)).toBe(
      true,
    );
  });
});
