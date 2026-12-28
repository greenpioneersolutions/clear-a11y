import { readFileSync } from 'node:fs';
import type { Engine } from '@clear-a11y/browser';
import { createFinding } from '@clear-a11y/core';
import {
  expectFinding,
  expectNoFinding,
  fixtureHarness,
  fixturesExpectedDir,
  fixturesPersonasFile,
  fixturesSiteDir,
  recordingsDir,
} from '@clear-a11y/test-utils';
import { join } from 'node:path';
import { loadExpected, runFixtureBenchmark, scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

describe('scan (integration)', () => {
  it('runs the static engine and returns a canonical result', async () => {
    const url = new URL('static/img-missing-alt.html', await harness.baseUrl()).href;
    const result = await scan({ targets: [url], config: { output: { screenshots: false } } });
    expect(result.schemaVersion).toBe(1);
    expect(result.pages).toEqual([
      { url, viewport: 'desktop', states: ['default'], title: 'Product page: image without alt' },
    ]);
    expectFinding(result.findings, { ruleId: 'static/image-alt', selector: '#hero' });
    expect(result.summary.byTier['violation']).toBeGreaterThan(0);
  });

  it('reports a label-in-name barrier once, though axe-core and engine-at both detect it', async () => {
    const url = new URL('at/label-in-name.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      only: ['static', 'at'],
      config: { output: { screenshots: false } },
    });
    const onButton = result.findings.filter(
      (f) => f.target.selector === '#search-button' && f.wcag.includes('2.5.3'),
    );
    expect(onButton).toHaveLength(1);
    expect(onButton[0]!.evidence.data?.['alsoReportedBy']).toEqual(
      expect.arrayContaining([expect.stringMatching(/label-in-name|label-content-name-mismatch/)]),
    );
  });

  it('gives mutating engines a fresh page per state and records engine errors', async () => {
    const url = new URL('blank.html', await harness.baseUrl()).href;
    const seen: string[] = [];
    const mutating: Engine = {
      name: 'engine-test',
      async run(ctx) {
        seen.push(
          `${ctx.state}:${await ctx.page.evaluate(() => document.body.dataset['touched'] ?? 'fresh')}`,
        );
        await ctx.page.evaluate(() => (document.body.dataset['touched'] = 'yes'));
        return [
          createFinding({
            // Per-state rule id: identical rule + selector in a state would be deduped against default.
            ruleId: `test/${ctx.state}`,
            wcag: ['4.1.2'],
            tier: 'likely',
            confidence: 0.6,
            engine: 'engine-test',
            page: { url: ctx.url, state: ctx.state },
            target: { selector: 'body' },
            message: 'test',
          }),
        ];
      },
    };
    const broken: Engine = {
      name: 'engine-broken',
      mutatesPage: false,
      run: async () => Promise.reject(new Error('kaboom')),
    };
    const result = await scan({
      targets: [url],
      engines: [mutating, broken],
      discoverStates: async () => [
        {
          id: 'menu:open',
          meta: {
            kind: 'menu',
            replay: async (p) => void (await p.evaluate(() => (document.title = 'menu'))),
          },
        },
      ],
    });
    expect(seen).toEqual(['default:fresh', 'menu:open:fresh']);
    expect(result.findings.map((f) => f.page.state).sort()).toEqual(['default', 'menu:open']);
    expect(result.errors.map((e) => `${e.engine}:${e.state}:${e.message}`)).toEqual([
      'engine-broken:default:kaboom',
      'engine-broken:menu:open:kaboom',
    ]);
  });

  it('lists page views an engine or state discovery ran out of time on (ADR 0026)', async () => {
    const url = new URL('blank.html', await harness.baseUrl()).href;
    const slow: Engine = {
      name: 'engine-slow',
      mutatesPage: false,
      async run(ctx) {
        if (ctx.state !== 'default') ctx.reportIncomplete?.('time-budget');
        return [];
      },
    };
    const result = await scan({
      targets: [url],
      engines: [slow],
      discoverStates: async (ctx) => {
        ctx.reportIncomplete?.('time-budget');
        return [{ id: 'menu:open', meta: { kind: 'menu' } }];
      },
    });
    expect(result.incompletePages).toEqual([
      {
        url,
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-states',
        reason: 'time-budget',
      },
      {
        url,
        state: 'menu:open',
        viewport: 'desktop',
        engine: 'engine-slow',
        reason: 'time-budget',
      },
      // engine-states' entry on default also stands for the states of the page view.
      {
        url,
        state: 'menu:open',
        viewport: 'desktop',
        engine: 'engine-states',
        reason: 'time-budget',
      },
    ]);
    // A record of work not done, not an error.
    expect(result.errors).toEqual([]);
  });

  it("settles axe's bypass question with the keyboard engine's verified skip control", async () => {
    // No in-page link, heading or main landmark: axe asks. The keyboard engine presses the skip
    // button, sees Tab land past the menu, and records a page-level 2.4.1 pass (ADR 0003).
    const url = new URL('keyboard/skip-button-ok.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      only: ['static', 'keyboard'],
      states: false,
      config: { output: { screenshots: false } },
    });
    expectNoFinding(result.findings, { ruleId: 'static/bypass' });
    expect(result.resolved).toEqual([
      expect.objectContaining({
        finding: expect.objectContaining({ ruleId: 'static/bypass', tier: 'needs-review' }),
        resolvedBy: expect.objectContaining({
          engine: 'engine-keyboard',
          ruleId: 'keyboard/skip-link-missing',
          selector: 'html',
          wcag: ['2.4.1'],
        }),
      }),
    ]);
  });

  it('drops needs-review findings that another engine verified as passes (ADR 0003)', async () => {
    const url = new URL('blank.html', await harness.baseUrl()).href;
    const review = (engine: string, selector: string, tier: 'needs-review' | 'likely') =>
      createFinding({
        ruleId: `${engine}/contrast`,
        wcag: ['1.4.3'],
        tier,
        confidence: 0.5,
        engine,
        page: { url },
        target: { selector },
        message: 'Background could not be determined.',
        ...(tier === 'needs-review' ? { question: 'Enough contrast?' } : {}),
      });
    const reviewer: Engine = {
      name: 'engine-reviewer',
      mutatesPage: false,
      run: async () => [
        review('engine-reviewer', 'h2', 'needs-review'),
        review('engine-reviewer', 'h3', 'likely'),
        review('engine-reviewer', 'p', 'needs-review'),
      ],
    };
    const measurer: Engine = {
      name: 'engine-measurer',
      async run(ctx) {
        for (const selector of ['h2', 'h3'])
          ctx.recordPass?.({ ruleId: 'measurer/contrast', wcag: ['1.4.3'], selector });
        return [];
      },
    };
    const judge: Engine = {
      name: 'ai-judges',
      mutatesPage: false,
      async run(ctx) {
        ctx.recordPass?.({ ruleId: 'ai/contrast', wcag: ['1.4.3'], selector: 'p' });
        return [];
      },
    };
    const result = await scan({
      targets: [url],
      engines: [reviewer, measurer, judge],
      states: false,
    });
    // h2: needs-review + deterministic pass -> resolved. h3: likely is never dropped.
    // p: only an AI pass -> kept.
    expect(result.findings.map((f) => `${f.target.selector} ${f.tier}`).sort()).toEqual([
      'h3 likely',
      'p needs-review',
    ]);
    expect(result.summary.resolved).toBe(1);
    expect(result.resolved).toHaveLength(1);
    expect(result.resolved?.[0]?.finding.target.selector).toBe('h2');
    expect(result.resolved?.[0]?.resolvedBy).toMatchObject({
      engine: 'engine-measurer',
      ruleId: 'measurer/contrast',
      page: { url, state: 'default', viewport: 'desktop' },
    });
  });

  it('benchmarks a fixture subset end to end', async () => {
    // Count the static pages the same way runFixtureBenchmark selects them, so adding a fixture
    // page doesn't break this test.
    const staticPages = (await loadExpected(fixturesExpectedDir())).filter((p) =>
      p.page.startsWith('static/'),
    );
    expect(staticPages.length).toBeGreaterThanOrEqual(7);
    const r = await runFixtureBenchmark({
      siteDir: fixturesSiteDir(),
      expectedDir: fixturesExpectedDir(),
      filter: 'static/',
      only: ['static'],
    });
    expect(r.pages).toBe(staticPages.length);
    // axe accepts a placeholder as a label; that issue belongs to the at layer. The low-contrast
    // tooltip only opens on hover, a state this static-only, default-state run never reaches; so
    // does the unnamed tooltip, which axe reports only in its `tooltip:open` state.
    // The image button with no visible label is a voice-layer issue and the fake list an at-layer
    // one, so a static-only run misses them too.
    expect(r.missed.map((m) => m.id)).toEqual([
      'static/form-missing-label#1',
      'static/image-button-no-alt#2',
      'static/popup-text-low-contrast#1',
      'static/scroll-region-not-focusable#2',
      'static/tooltip-no-name#1',
    ]);
    expect(r.violation.precision).toBe(1);
    // Scans every static/ fixture page, and each axe rule page batch adds more: allow 3 minutes.
  }, 180_000);

  it('runs persona tasks through the registry; findings are never violations', async () => {
    const personas = JSON.parse(readFileSync(fixturesPersonasFile(), 'utf-8')) as Record<
      string,
      unknown
    >;
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [
        new URL('persona/checkout-keyboard-blocked.html', base).href,
        new URL('persona/checkout-keyboard-ok.html', base).href,
      ],
      only: ['personas'],
      config: { personas, output: { screenshots: false } },
    });
    const f = expectFinding(result.findings, { ruleId: 'persona/task-blocked', selector: '#pay' });
    expect(f).toMatchObject({ engine: 'persona-keyboard-only', tier: 'likely', wcag: ['2.1.1'] });
    expect(f.page.url).toContain('checkout-keyboard-blocked.html');
    expect(result.findings.filter((x) => x.page.url.includes('-ok.html'))).toEqual([]);
    expect(result.findings.every((x) => x.tier !== 'violation')).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('benchmarks the persona layer with fixtures/personas.json', async () => {
    const personas = JSON.parse(readFileSync(fixturesPersonasFile(), 'utf-8')) as Record<
      string,
      unknown
    >;
    const r = await runFixtureBenchmark({
      siteDir: fixturesSiteDir(),
      expectedDir: fixturesExpectedDir(),
      filter: 'persona/',
      only: ['personas'],
      personas,
    });
    // keyboard checkout and basket, screen-reader sign-up, voice-control RSVP
    expect(r.byLayer['persona']).toMatchObject({ expected: 4, matched: 4 });
    expect(r.correctPatternNoise).toEqual([]);
    expect(r.violation.total).toBe(0);
  });
});

const finding = (ruleId: string, state: string, url: string, selector = 'body') =>
  createFinding({
    ruleId,
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 0.9,
    engine: 'engine-test',
    page: { url, state },
    target: { selector },
    message: 'test',
  });

describe('AI judges in a scan (mock provider, synthetic recordings)', () => {
  const ai = {
    provider: 'mock' as const,
    recordingsDir: join(recordingsDir(), 'ai'),
    reportUncertain: false,
    judges: ['alt-text-set' as const],
  };

  it('reports image-set findings per image and lists "checked: sufficient" records', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [
        new URL('ai/image-set-redundant.html', base).href,
        new URL('ai/image-set-ok.html', base).href,
      ],
      only: ['ai'],
      config: { ai, output: { screenshots: false } },
    });
    for (const selector of ['#photo-front', '#photo-back', '#photo-lining', '#colours'])
      expectFinding(result.findings, { ruleId: 'ai/alt-text-set', selector, tier: 'likely' });
    expect(result.findings.every((f) => f.tier !== 'violation')).toBe(true);
    // The correct-pattern page: no findings, eleven images checked and judged sufficient.
    expect(result.findings.filter((f) => f.page.url.endsWith('image-set-ok.html'))).toEqual([]);
    expect(result.checked).toHaveLength(11);
    expect(result.checked?.[0]).toMatchObject({
      ruleId: 'ai/alt-text-set',
      // Stamped by the runner with the engine it called (ADR 0003), not the judge.
      engine: 'ai-judges',
      selector: '#ok-front',
      evidence: { data: { checked: 'sufficient' } },
    });
  });

  it('hands engine-at announcements to the AI judges (ADR 0018)', async () => {
    const url = new URL('ai/aria-communication.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      only: ['at', 'ai'],
      states: false,
      config: { ai: { ...ai, judges: ['aria-communication'] }, output: { screenshots: false } },
    });
    // The status messages only exist after engine-at pressed the buttons: the AI judge heard them
    // through the runner, then reviewed them on the untouched page.
    for (const selector of ['#save-status', '#step-status']) {
      const f = expectFinding(result.findings, { ruleId: 'ai/aria-communication', selector });
      expect(f.tier).toBe('needs-review');
    }
    expectFinding(result.findings, { ruleId: 'ai/aria-communication', selector: '#remove-item' });
    expect(
      result.findings.every((f) => !f.engine.startsWith('ai-') || f.tier !== 'violation'),
    ).toBe(true);
  });

  it('runs engines that read observations after every other engine of the page view', async () => {
    const url = new URL('blank.html', await harness.baseUrl()).href;
    const order: string[] = [];
    const reader: Engine = {
      name: 'engine-reader',
      mutatesPage: false,
      readsObservations: true,
      async run(ctx) {
        order.push(`reader:${(ctx.observations?.() ?? []).map((o) => o.text).join(',')}`);
        return [];
      },
    };
    const writer: Engine = {
      name: 'engine-writer',
      async run(ctx) {
        order.push('writer');
        ctx.recordObservation?.({
          kind: 'announcement',
          politeness: 'polite',
          text: 'hi',
          region: 'body',
        });
        return [];
      },
    };
    const early: Engine = {
      name: 'engine-early',
      mutatesPage: false,
      async run() {
        order.push('early');
        return [];
      },
    };
    await scan({ targets: [url], engines: [reader, writer, early], states: false });
    expect(order).toEqual(['early', 'writer', 'reader:hi']);
  });

  it('records nothing as checked without a provider', async () => {
    const url = new URL('ai/image-set-ok.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      only: ['ai'],
      config: { output: { screenshots: false } },
    });
    expect(result.findings).toEqual([]);
    expect(result).not.toHaveProperty('checked');
  });
});

describe('state pipeline (integration)', () => {
  it('finds a barrier that only exists inside an opened menu, in that state only', async () => {
    const url = new URL('states/menu-hidden-link-no-name.html', await harness.baseUrl()).href;
    const result = await scan({ targets: [url], config: { output: { screenshots: false } } });
    expect(result.pages[0]?.states).toEqual(['default', 'menu:open#site-menu']);
    const link = expectFinding(result.findings, {
      ruleId: 'static/link-name',
      selector: '#menu-account',
    });
    expect(link.page.state).toBe('menu:open#site-menu');
    expect(
      result.findings.filter(
        (f) => f.page.state === 'default' && f.target.selector === '#menu-account',
      ),
    ).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  describe('language switchers in menus and selects (#209)', () => {
    const scanPage = async (path: string, only = ['at', 'states']) => {
      const url = new URL(path, await harness.baseUrl()).href;
      return scan({ targets: [url], only, config: { output: { screenshots: false } } });
    };
    const onLanguage = (result: Awaited<ReturnType<typeof scanPage>>) =>
      result.findings.filter((f) => f.ruleId === 'at/page-language-mismatch');

    it.each([
      ['at/page-language-switcher-menu.html', '#lang-fr', 'menu'],
      ['at/page-language-switcher-select.html', '#lang-picker', 'select'],
    ])(
      '%s: engine-at reports the switched state on the control that switched it',
      async (path, selector, control) => {
        const result = await scanPage(path);
        expect(result.pages[0]?.states).toContain('language#fr');
        const f = expectFinding(result.findings, { ruleId: 'at/page-language-mismatch', selector });
        expect(f.page.state).toBe('language#fr');
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          trigger: 'language-switcher',
          control,
          target: 'fr',
          declared: 'en',
        });
        expect(onLanguage(result)).toHaveLength(1);
      },
    );

    it.each(['at/page-language-switcher-menu-ok.html', 'at/page-language-switcher-select-ok.html'])(
      '%s: no finding when the switcher updates lang',
      async (path) => {
        const result = await scanPage(path);
        expect(result.pages[0]?.states).toContain('language#fr');
        expect(onLanguage(result)).toEqual([]);
      },
    );

    it('does not try language switchers when engine-at is not running', async () => {
      const result = await scanPage('at/page-language-switcher-select.html', ['static', 'states']);
      expect(result.pages[0]?.states).toEqual(['default']);
    });
  });

  it('runs engine-states in the default state, where it finds unassociated form errors', async () => {
    const url = new URL('states/form-errors.html', await harness.baseUrl()).href;
    const result = await scan({ targets: [url], config: { output: { screenshots: false } } });
    expect(result.pages[0]?.states).toEqual([
      'default',
      'form-empty#signup',
      'form-invalid#signup',
    ]);
    const f = expectFinding(result.findings, {
      ruleId: 'states/error-not-associated',
      selector: '#email',
    });
    expect(f.tier).toBe('violation');
  });

  it('passes state and stateMeta to every engine except the explorer, on a fresh replayed page', async () => {
    const url = new URL('states/modal-focus.html', await harness.baseUrl()).href;
    const seen: string[] = [];
    const recorder = (name: string, mutatesPage: boolean): Engine => ({
      name,
      mutatesPage,
      async run(ctx) {
        const open = await ctx.page.locator('#settings-dialog').isVisible();
        seen.push(
          `${name} ${ctx.state} ${ctx.stateMeta?.kind} ${ctx.stateMeta?.triggerSelector ?? '-'} ${open}`,
        );
        return [
          finding('test/same', ctx.state, ctx.url),
          finding(`test/${ctx.state}`, ctx.state, ctx.url),
        ];
      },
    });
    const result = await scan({
      targets: [url],
      engines: [
        recorder('engine-reader', false),
        recorder('engine-writer', true),
        recorder('engine-states', true),
      ],
    });
    expect(seen).toEqual([
      'engine-reader default default - false',
      'engine-writer default default - false',
      'engine-states default default - false',
      'engine-reader dialog:open#settings-dialog dialog #open-settings true',
      'engine-writer dialog:open#settings-dialog dialog #open-settings true',
    ]);
    // Same rule + selector as in the default state: dropped from the state run.
    expect(result.findings.map((f) => `${f.ruleId} ${f.page.state}`).sort()).toEqual([
      'test/default default',
      'test/dialog:open#settings-dialog dialog:open#settings-dialog',
      'test/same default',
    ]);
  });

  it('skips states that do not verify after replay, and records why', async () => {
    const url = new URL('blank.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      engines: [{ name: 'engine-noop', mutatesPage: false, run: async () => [] }],
      discoverStates: async () => [
        { id: 'menu:open#ghost', meta: { kind: 'menu' }, verify: async () => false },
      ],
    });
    expect(result.pages[0]?.states).toEqual(['default']);
    expect(result.errors.map((e) => `${e.engine} ${e.state} ${e.message}`)).toEqual([
      'runner menu:open#ghost could not replay state: state did not verify after replay',
    ]);
  });

  it('can skip state discovery', async () => {
    const url = new URL('states/menu-hidden-link-no-name.html', await harness.baseUrl()).href;
    const result = await scan({
      targets: [url],
      states: false,
      config: { output: { screenshots: false } },
    });
    expect(result.pages[0]?.states).toEqual(['default']);
    expectNoFinding(result.findings, { selector: '#menu-account' });
    const off = await scan({
      targets: [url],
      config: { engines: { states: false }, output: { screenshots: false } },
    });
    expect(off.pages[0]?.states).toEqual(['default']);
  });

  it('reports progress per page and stops between pages when aborted', async () => {
    const base = await harness.baseUrl();
    const urls = ['blank.html', 'static/ok.html'].map((p) => new URL(p, base).href);
    const progress: unknown[] = [];
    await scan({
      targets: urls,
      engines: [],
      states: false,
      onProgress: (p) => progress.push(p),
    });
    expect(progress).toEqual([
      { done: 0, total: 2, url: urls[0] },
      { done: 1, total: 2, url: urls[1] },
      { done: 2, total: 2 },
    ]);
    const controller = new AbortController();
    await expect(
      scan({
        targets: urls,
        engines: [],
        states: false,
        signal: controller.signal,
        onProgress: (p) => {
          if (p.done === 0) controller.abort();
        },
      }),
    ).rejects.toThrow();
  });
});
