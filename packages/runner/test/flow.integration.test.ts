import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Engine, Logger } from '@clear-a11y/browser';
import { createFinding, placeholderText, ScanResultSchema } from '@clear-a11y/core';
import {
  expectFinding,
  fixtureHarness,
  fixturesDir,
  startStaticServer,
} from '@clear-a11y/test-utils';
import { createWidgetsEngine } from '@clear-a11y/engine-widgets';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

// Made-up values for the local fixture site, set by the test (ADR 0036, section 5).
const USER = 'reader@example.test';
const PASSWORD = 'fixture-pass-7d1c9e';
const env = { CLEAR_A11Y_FLOW_SHOP_USER: USER, CLEAR_A11Y_FLOW_SHOP_PASSWORD: PASSWORD };
// How reports show the password placeholder, built rather than written out.
const PASSWORD_PLACEHOLDER = placeholderText({
  kind: 'env',
  name: 'CLEAR_A11Y_FLOW_SHOP_PASSWORD',
});

/** The fixture flow, started on this run's fixture server instead of the dev port. */
async function shopFlow(): Promise<Record<string, unknown>> {
  const flow = JSON.parse(
    readFileSync(join(fixturesDir(), 'flows', 'shop-checkout.flow.json'), 'utf-8'),
  ) as Record<string, unknown>;
  return { ...flow, start: new URL('flow/shop-sign-in.html', await harness.baseUrl()).href };
}

function memoryLog(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const push = (m: string, d?: Record<string, unknown>) =>
    lines.push(`${m} ${JSON.stringify(d ?? {})}`);
  return { lines, debug: push, info: push, warn: push, error: push };
}

describe('recorded flows (integration)', () => {
  it('replays sign-in, basket and checkout, scanning each step as a page state', async () => {
    const base = await harness.baseUrl();
    const log = memoryLog();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static', 'states'],
      flows: [await shopFlow()],
      flowEnv: env,
      log,
      config: { output: { screenshots: false } },
    });
    expect(ScanResultSchema.parse(result).flows).toHaveLength(1);
    const run = result.flows?.[0];
    expect(run).toMatchObject({ id: 'shop', viewport: 'desktop', status: 'completed' });
    expect(run?.scans.map((s) => [s.state, s.status])).toEqual([
      ['shop/sign-in', 'scanned'],
      ['shop/basket', 'scanned'],
      ['shop/checkout', 'scanned'],
    ]);
    // Steps are listed with their placeholders.
    expect(run?.steps.map((s) => s.description)).toContain(
      `type into label "Password": ${PASSWORD_PLACEHOLDER}`,
    );

    // The seeded barrier on the checkout step, with the flow's page state.
    expectFinding(
      result.findings.filter((f) => f.page.state === 'shop/checkout'),
      { ruleId: 'static/label', selector: '#gift-message' },
    );
    // The sign-in and basket steps have nothing for axe-core (the basket's barrier is the keyboard
    // engine's, tested below).
    expect(
      result.findings.filter(
        (f) =>
          f.engine === 'engine-static' &&
          (f.page.state === 'shop/sign-in' || f.page.state === 'shop/basket'),
      ),
    ).toEqual([]);

    // The explorer never presses "Place order" on a flow page, and the report says so.
    const checkout = run?.scans.find((s) => s.state === 'shop/checkout');
    expect(checkout?.skippedControls?.map((c) => c.name)).toContain('Place order');
    // The flow pressed "Check out" before this step, so no replay is made here (Amendment 1): the
    // state explorer, which needs replays, didn't run there, and the gap is recorded.
    expect(checkout?.enginesNotRun).toContain('engine-states');
    expect(result.incompletePages).toContainEqual(
      expect.objectContaining({
        state: 'shop/checkout',
        engine: 'engine-states',
        reason: 'incomplete',
      }),
    );
    expect(result.pages.map((p) => p.states[0])).toEqual(
      expect.arrayContaining(['shop/sign-in', 'shop/basket', 'shop/checkout']),
    );

    // The typed password appears nowhere: not in the result, not in the log.
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(log.lines.join('\n')).not.toContain(PASSWORD);
  }, 120_000);

  it('runs the keyboard engine on a replay of each step and finds the basket step’s barrier', async () => {
    const base = await harness.baseUrl();
    const log = memoryLog();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static', 'keyboard'],
      flows: [await shopFlow()],
      flowEnv: env,
      log,
      config: { output: { screenshots: false } },
    });
    const run = result.flows?.[0];
    expect(run).toMatchObject({ id: 'shop', status: 'completed' });
    // The keyboard engine changes the page: it ran on a fresh replay of the sign-in and basket
    // steps (ADR 0035, section 4), never on the live page the flow went on from.
    for (const s of run?.scans ?? []) expect(s.status, s.state).toBe('scanned');
    for (const state of ['shop/sign-in', 'shop/basket']) {
      const s = run?.scans.find((x) => x.state === state);
      expect(s?.enginesNotRun ?? [], state).not.toContain('engine-keyboard');
      expect(s?.replaysSkipped, state).toBeUndefined();
    }
    // The flow pressed "Check out" before the checkout step: a replay would press it again, so
    // by default none is made there, and the gap is recorded (Amendment 1, Proposed).
    const checkout = run?.scans.find((x) => x.state === 'shop/checkout');
    expect(checkout?.enginesNotRun).toContain('engine-keyboard');
    expect(checkout?.replaysSkipped).toContain('Check out');
    expect(result.incompletePages).toContainEqual(
      expect.objectContaining({
        state: 'shop/checkout',
        engine: 'engine-keyboard',
        reason: 'incomplete',
      }),
    );
    // The barrier is on the basket, reached only after signing in.
    const basket = expectFinding(
      result.findings.filter((f) => f.page.state === 'shop/basket'),
      { ruleId: 'keyboard/focus-not-visible', selector: '#check-out', engine: 'engine-keyboard' },
    );
    expect(basket.page.url).toBe(new URL('flow/shop-basket.html', base).href);
    expect(
      result.findings.filter(
        (f) => f.page.state === 'shop/sign-in' && f.engine === 'engine-keyboard',
      ),
    ).toEqual([]);
    // Each replay typed the password again: it still appears nowhere.
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(log.lines.join('\n')).not.toContain(PASSWORD);
  }, 180_000);

  it('runs no engine that changes the page with "restore": "none", and records the gap', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static', 'keyboard'],
      flows: [{ ...(await shopFlow()), restore: 'none' }],
      flowEnv: env,
      config: { output: { screenshots: false } },
    });
    const basket = result.flows?.[0]?.scans.find((s) => s.state === 'shop/basket');
    expect(basket?.status).toBe('scanned');
    expect(basket?.enginesNotRun).toContain('engine-keyboard');
    expect(result.incompletePages).toContainEqual(
      expect.objectContaining({
        state: 'shop/basket',
        engine: 'engine-keyboard',
        reason: 'incomplete',
      }),
    );
    expect(
      result.findings.filter(
        (f) => f.page.state.startsWith('shop/') && f.engine === 'engine-keyboard',
      ),
    ).toEqual([]);
  }, 120_000);

  it('gives an engine’s own ctx.restore a fresh page at the same step, within the limit', async () => {
    const base = await harness.baseUrl();
    // A test engine that asks for three more copies of the step: the runner's replay for its
    // first page leaves two of the step's three.
    const probe: Engine = {
      name: 'engine-restore-probe',
      mutatesPage: true,
      runsOnFlowSteps: true,
      async run(ctx) {
        if (!ctx.flowStep) return [];
        const first = ctx.page;
        const urls: string[] = [];
        let swapped = true;
        for (let i = 0; i < 3; i++) {
          const page = await ctx.restore?.();
          urls.push(page ? page.url() : 'none');
          if (page && (ctx.page !== page || page === first)) swapped = false;
        }
        return [
          createFinding({
            ruleId: 'test/restore-probe',
            wcag: ['4.1.2'],
            tier: 'likely',
            confidence: 0.5,
            engine: 'engine-restore-probe',
            page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
            target: { selector: 'html' },
            message: 'Restore probe.',
            evidence: { data: { urls, swapped, first: first.url() } },
          }),
        ];
      },
    };
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      engines: [probe],
      states: false,
      flows: [await shopFlow()],
      flowEnv: env,
      config: { output: { screenshots: false } },
    });
    const basketUrl = new URL('flow/shop-basket.html', base).href;
    const found = result.findings.find((f) => f.page.state === 'shop/basket');
    expect(found?.evidence.data).toEqual({
      urls: [basketUrl, basketUrl, 'none'],
      swapped: true,
      first: basketUrl,
    });
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  }, 180_000);

  it('runs engine-widgets at a later flow step with a higher flows.maxReplaysPerScan, and lists it not run at the default', async () => {
    const siteDir = mkdtempSync(join(tmpdir(), 'flow-widgets-'));
    const site = await startStaticServer({ root: siteDir });
    try {
      const head = (title: string) =>
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
        title +
        '</title><style>:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }</style></head>';
      writeFileSync(
        join(siteDir, 'start.html'),
        head('Shoe shop') +
          '<body><main><h1>Shoe shop</h1><p><a href="/faq.html">Questions</a></p></main></body></html>',
      );
      // The seeded barrier of fixtures/site/widgets/disclosure-keyboard.html: a div "button" that
      // listens only for clicks, so Enter and Space do nothing (2.1.1).
      writeFileSync(
        join(siteDir, 'faq.html'),
        head('Shoe questions') +
          '<body><main><h1>Shoe questions</h1><h2><div id="returns-toggle" role="button" tabindex="0" aria-expanded="false" aria-controls="returns-panel">Can I return worn shoes?</div></h2>' +
          '<div id="returns-panel" hidden><p>Yes, within 30 days.</p></div></main>' +
          "<script>const b = document.getElementById('returns-toggle'); b.addEventListener('click', () => { const p = document.getElementById('returns-panel'); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); });</script>" +
          '</body></html>',
      );
      // Three engines that change the page and run on flow steps, ahead of engine-widgets in
      // replay order (Amendment 2): at the default limit of 3 they take every replay.
      const noop = (name: string): Engine => ({
        name,
        mutatesPage: true,
        runsOnFlowSteps: true,
        run: async () => [],
      });
      const flow = {
        format: 'clear-a11y-flow',
        version: 1,
        id: 'faq-flow',
        name: 'Questions',
        start: site.url('/start.html'),
        steps: [
          { do: 'scan', state: 'start' },
          { do: 'click', target: { role: 'link', name: 'Questions' } },
          { do: 'scan', state: 'faq' },
        ],
      };
      const run = (maxReplaysPerScan?: number) =>
        scan({
          targets: [site.url('/start.html')],
          engines: [
            noop('engine-test-one'),
            noop('engine-test-two'),
            noop('engine-test-three'),
            createWidgetsEngine(),
          ],
          states: false,
          flows: [flow],
          flowEnv: {},
          config: {
            output: { screenshots: false },
            ...(maxReplaysPerScan !== undefined ? { flows: { maxReplaysPerScan } } : {}),
          },
        });
      const onFaq = (r: Awaited<ReturnType<typeof run>>) =>
        r.findings.filter((f) => f.page.state === 'faq-flow/faq' && f.engine === 'engine-widgets');

      const byDefault = await run();
      const faqDefault = byDefault.flows?.[0]?.scans.find((x) => x.state === 'faq-flow/faq');
      expect(faqDefault?.status).toBe('scanned');
      expect(faqDefault?.enginesNotRun).toContain('engine-widgets');
      expect(faqDefault?.replays).toEqual({ limit: 3, used: 3, failed: 0 });
      expect(byDefault.incompletePages).toContainEqual(
        expect.objectContaining({
          state: 'faq-flow/faq',
          engine: 'engine-widgets',
          reason: 'incomplete',
        }),
      );
      expect(onFaq(byDefault)).toEqual([]);

      const raised = await run(10);
      const faq = raised.flows?.[0]?.scans.find((x) => x.state === 'faq-flow/faq');
      expect(faq?.enginesNotRun ?? []).not.toContain('engine-widgets');
      expect(faq?.replays?.limit).toBe(10);
      expect(faq?.replays?.used).toBeGreaterThanOrEqual(4);
      const found = expectFinding(onFaq(raised), {
        ruleId: 'widgets/disclosure-keyboard',
        selector: '#returns-toggle',
        engine: 'engine-widgets',
      });
      expect(found.page.url).toBe(site.url('/faq.html'));
    } finally {
      await site.close();
      rmSync(siteDir, { recursive: true, force: true });
    }
  }, 180_000);

  it('lets no request that changes something leave a replay page, whatever an engine presses', async () => {
    // A site whose disclosure saves a setting with a POST when it is opened. The flow never
    // presses it; engine-widgets presses Enter and Space on it on a replay of the step.
    const head =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Account</title><style>:focus-visible { outline: 3px solid #1a5fb4; }</style></head>';
    const pages: Record<string, string> = {
      '/start.html':
        head +
        '<body><main><h1>Account</h1><p><a href="/settings.html">Settings</a></p></main></body></html>',
      '/settings.html':
        head +
        '<body><main><h1>Settings</h1><button type="button" id="shipping" aria-expanded="false" aria-controls="shipping-panel">Shipping options</button>' +
        '<div id="shipping-panel" hidden><p>Standard or express.</p></div>' +
        // A search form that posts into a new tab, and a link that signs out in a new tab: what a
        // page opens from a press must be guarded too, not only the page itself.
        '<form id="search" action="/search" method="post" target="_blank"><label>Search <input name="q" value="boots"></label> <button type="submit">Find</button></form>' +
        '<p><a id="out" href="/logout" target="_blank">Sign out everywhere</a></p></main>' +
        "<script>const b = document.getElementById('shipping'); b.addEventListener('click', () => { fetch('/save', { method: 'POST', body: 'opened' }).catch(() => undefined); const p = document.getElementById('shipping-panel'); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); });</script>" +
        '</body></html>',
    };
    const posts: string[] = [];
    const logouts: string[] = [];
    const server = createServer((req, res) => {
      if ((req.url ?? '').startsWith('/logout')) logouts.push(req.url ?? '');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        posts.push(`${req.method} ${req.url}`);
        res.writeHead(204).end();
        return;
      }
      const body = pages[(req.url ?? '/').split('?')[0] ?? '/'];
      if (body === undefined) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      // A test engine that submits the new-tab form and follows the new-tab link on the replay.
      const popupProbe: Engine = {
        name: 'engine-popup-probe',
        mutatesPage: true,
        runsOnFlowSteps: true,
        async run(ctx) {
          if (!ctx.flowStep) return [];
          await ctx.page
            .evaluate(() => (document.getElementById('search') as HTMLFormElement).requestSubmit())
            .catch(() => undefined);
          await ctx.page.click('#out', { timeout: 2_000 }).catch(() => undefined);
          await ctx.page.waitForTimeout(500);
          return [];
        },
      };
      const result = await scan({
        targets: [`${origin}/start.html`],
        engines: [createWidgetsEngine(), popupProbe],
        states: false,
        flows: [
          {
            format: 'clear-a11y-flow',
            version: 1,
            id: 'account',
            name: 'Account settings',
            start: `${origin}/start.html`,
            steps: [
              { do: 'click', target: { role: 'link', name: 'Settings' } },
              { do: 'scan', state: 'settings' },
            ],
          },
        ],
        flowEnv: {},
        config: { output: { screenshots: false }, flows: { maxReplaysPerScan: 10 } },
      });
      const step = result.flows?.[0]?.scans.find((x) => x.state === 'account/settings');
      expect(step?.status).toBe('scanned');
      expect(step?.enginesNotRun ?? []).not.toContain('engine-widgets');
      // The disclosure was pressed on a replay, the form was posted into a new tab and the link
      // was followed into one: nothing reached the server.
      expect(posts).toEqual([]);
      expect(logouts).toEqual([]);
      expect(result.incompletePages).toContainEqual(
        expect.objectContaining({
          state: 'account/settings',
          engine: 'engine-popup-probe',
          reason: 'incomplete',
        }),
      );
      // The guard stopped what the press set off, so the engine is recorded as not finished there.
      expect(result.incompletePages).toContainEqual(
        expect.objectContaining({
          state: 'account/settings',
          engine: 'engine-widgets',
          reason: 'incomplete',
        }),
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 120_000);

  it('does not start a flow whose placeholder is missing, and names the placeholder', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [await shopFlow()],
      flowEnv: { CLEAR_A11Y_FLOW_SHOP_USER: USER },
      config: { output: { screenshots: false } },
    });
    expect(result.flows?.[0]).toMatchObject({ status: 'not-started' });
    expect(result.flows?.[0]?.scans.every((s) => s.status === 'not-scanned')).toBe(true);
    const error = result.errors.find((e) => e.engine === 'flow');
    expect(error?.message).toContain(PASSWORD_PLACEHOLDER);
    expect(result.findings.some((f) => f.page.state.startsWith('shop/'))).toBe(false);
  }, 60_000);

  it('stops at a step that would leave the scan’s origins and keeps earlier scan steps', async () => {
    const base = await harness.baseUrl();
    // localhost is a different origin from the fixture server's 127.0.0.1.
    const offOrigin = new URL('flow/shop-basket.html', base).href.replace('127.0.0.1', 'localhost');
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'leave',
          name: 'Leaves the site',
          start: new URL('flow/shop-basket.html', base).href,
          steps: [
            { do: 'scan', state: 'basket' },
            { do: 'go', url: offOrigin },
            { do: 'scan', state: 'elsewhere' },
          ],
        },
      ],
      flowEnv: {},
      config: { output: { screenshots: false } },
    });
    const run = result.flows?.[0];
    expect(run).toMatchObject({ status: 'stopped', stopped: { step: 2 } });
    expect(run?.stopped?.reason).toContain('localhost');
    expect(run?.scans.map((s) => s.status)).toEqual(['scanned', 'not-scanned']);
    expect(result.errors.some((e) => e.engine === 'flow' && e.message.includes('step 2'))).toBe(
      true,
    );
  }, 60_000);

  it('refuses to type literal text into a password field', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'literal',
          name: 'Literal password',
          start: new URL('flow/shop-sign-in.html', base).href,
          steps: [
            { do: 'type', target: { label: 'Password' }, value: 'not-a-placeholder' },
            { do: 'scan', state: 'after' },
          ],
        },
      ],
      flowEnv: {},
      config: { output: { screenshots: false } },
    });
    expect(result.flows?.[0]).toMatchObject({ status: 'stopped', stopped: { step: 1 } });
    expect(result.flows?.[0]?.stopped?.reason).toContain('placeholder');
  }, 60_000);

  // A fixed script: the address and delay come from the button's data attributes, not from code.
  const REDIRECT_SCRIPT =
    "const go = document.getElementById('go'); go.addEventListener('click', () => setTimeout(() => location.assign(go.dataset.href), Number(go.dataset.delay)));";
  const attr = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  it('never scans a page a delayed redirect took to an origin outside the scan', async () => {
    // Two local servers are two origins: the flow may visit only the first.
    const siteDir = mkdtempSync(join(tmpdir(), 'flow-site-'));
    const otherDir = mkdtempSync(join(tmpdir(), 'flow-other-'));
    const other = await startStaticServer({ root: otherDir });
    const site = await startStaticServer({ root: siteDir });
    try {
      writeFileSync(
        join(otherDir, 'elsewhere.html'),
        '<!doctype html><html lang="en"><head><title>Elsewhere</title></head><body><main><h1>Elsewhere</h1><span>Note</span><input id="leak" type="text"></main></body></html>',
      );
      for (const [name, delay] of [
        ['fast.html', 300],
        ['slow.html', 1500],
      ] as const) {
        writeFileSync(
          join(siteDir, name),
          `<!doctype html><html lang="en"><head><title>Start</title></head><body><main><h1>Start</h1><button type="button" id="go" data-href="${attr(other.url('/elsewhere.html'))}" data-delay="${delay}">Continue</button></main><script>${REDIRECT_SCRIPT}</script></body></html>`,
        );
      }
      const flowFor = (id: string, page: string) => ({
        format: 'clear-a11y-flow',
        version: 1,
        id,
        name: `Redirect (${page})`,
        start: site.url(`/${page}`),
        steps: [
          { do: 'scan', state: 'before' },
          { do: 'click', target: { role: 'button', name: 'Continue' } },
          { do: 'scan', state: 'after' },
          { do: 'waitFor', text: 'Never shown' },
        ],
      });
      const result = await scan({
        targets: [site.url('/fast.html')],
        only: ['static'],
        flows: [flowFor('fast', 'fast.html'), flowFor('slow', 'slow.html')],
        flowEnv: {},
        config: { output: { screenshots: false } },
      });
      // Nothing from the other origin is reported, under any state.
      expect(result.findings.filter((f) => f.target.selector.includes('#leak'))).toEqual([]);
      expect(result.findings.some((f) => f.page.url.startsWith(other.origin))).toBe(false);
      for (const run of result.flows ?? []) {
        expect(run.status).toBe('stopped');
        for (const s of run.scans.filter((x) => x.status === 'scanned'))
          expect(s.url?.startsWith(site.origin), `${run.id}/${s.state}`).toBe(true);
      }
      // The fast redirect is seen right after the click, before the second scan step.
      const fast = result.flows?.find((r) => r.id === 'fast');
      expect(fast?.stopped?.reason).toContain(other.origin);
      expect(fast?.scans.map((x) => x.status)).toEqual(['scanned', 'not-scanned']);
    } finally {
      await site.close();
      await other.close();
      rmSync(siteDir, { recursive: true, force: true });
      rmSync(otherDir, { recursive: true, force: true });
    }
  }, 90_000);
});
