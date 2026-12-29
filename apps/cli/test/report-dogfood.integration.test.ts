import { mkdtempSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  launchBrowser,
  startStaticServer,
  type BrowserSession,
  type StaticServer,
} from '@clear-a11y/browser';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { toHtml } from '@clear-a11y/reporter';
import { scan } from '@clear-a11y/runner';
import { fixturesSiteDir, startFixtureServer } from '@clear-a11y/test-utils';
import { run } from '../src/index.js';

// The project folder the scan index goes in (RFC 0002): a temp folder, never the repo.
const project = mkdtempSync(join(tmpdir(), 'clear-a11y-cli-project-'));

const PAGES = [
  'keyboard/focus-order-backward.html', // focus path with a backward jump
  'keyboard/skip-link-missing.html', // needs-review finding (review queue)
  'static/img-missing-alt.html', // violation with a screenshot crop
  'visual/low-contrast.html',
  'voice/no-match.html', // voice command that reaches nothing, with a suggested name
  'voice/ambiguous-name.html', // voice command that reaches several controls (a list)
  'at/reading-order.html', // reading order next to the on-screen order (1.3.2)
  'at/layout-table-reading-order.html', // a layout table read row by row (1.3.2, F49)
];

/** A problem group the scanned fixtures produce (static/img-missing-alt.html), for a drill-in. */
const IMAGE_ALT = 'static/image-alt';
/** The reading-order group (at/reading-order.html), whose detail shows the two orders side by side. */
const READING_ORDER = 'at/reading-order';

const DESKTOP_AND_REFLOW = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'reflow', width: 320, height: 256 },
];

/**
 * Practice what we test: the HTML report Clear A11Y writes must itself pass Clear A11Y.
 * Scans a few fixture pages, writes report.html, serves it, and scans it with every engine.
 */
describe('HTML report dogfood (integration)', () => {
  let fixtures: StaticServer;
  let reports: StaticServer;
  let session: BrowserSession;
  let out: string;
  let reportUrl: string;
  let source: ScanResult;

  beforeAll(async () => {
    fixtures = await startFixtureServer();
    out = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-'));
    const code = await run(
      ['scan', ...PAGES.map((p) => fixtures.url(p)), '--out', out, '--format', 'json,sarif,html'],
      { out: () => undefined, err: () => undefined, setExitCode: () => undefined, cwd: project },
    );
    expect(code).toBe(1); // the fixtures have violations
    source = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8'));
    reports = await startStaticServer({ root: out });
    reportUrl = reports.url('report.html');
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
    await fixtures?.close();
  });

  it('writes a report with a focus path, screenshots and review questions', async () => {
    const html = await readFile(join(out, 'report.html'), 'utf-8');
    expect(source.findings.some((f) => f.evidence.focusPath?.some((s) => s.backward))).toBe(true);
    expect(source.findings.some((f) => f.tier === 'needs-review')).toBe(true);
    expect(source.findings.some((f) => f.ruleId === IMAGE_ALT)).toBe(true);
    expect(html).toContain('backward jump</strong>');
    expect(html).toContain('<fieldset class="question"');
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).toContain('<dt>Voice command</dt>');
    expect(html).toContain('<ul class="voice-reached">');
    expect(source.findings.some((f) => f.ruleId === READING_ORDER)).toBe(true);
    expect(html).toContain('<figure class="order-compare">');
    expect(html).toContain('<span class="oc-tag oc-moved">');
    // The reading-order crop with each item's number drawn on it (#199 item 6).
    expect(html).toContain('<div class="ob-canvas"><img src="data:image/png;base64,');
    expect(html).toContain('<span class="ob-num" data-n="1" aria-hidden="true"');
    const sarif = JSON.parse(await readFile(join(out, 'report.sarif'), 'utf-8'));
    expect(sarif.runs[0].results).toHaveLength(source.findings.length);
  });

  it('passes a full Clear A11Y scan: zero violation, likely and needs-review findings', async () => {
    const result = await scan({ targets: [reportUrl], session });
    const summary = result.findings.map(
      (f) => `${f.tier} ${f.ruleId} ${f.target.selector}: ${f.message}`,
    );
    expect(result.errors).toEqual([]);
    expect(result.pages[0]?.error).toBeUndefined();
    expect(summary).toEqual([]);
  }, 240_000);

  it('makes no network requests besides the report itself', async () => {
    const opened = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      const requests: string[] = [];
      opened.page.on('request', (r) => requests.push(r.url()));
      const errors: string[] = [];
      opened.page.on('pageerror', (e) => errors.push(e.message));
      await opened.page.goto(reportUrl, { waitUntil: 'networkidle' });
      expect(requests).toEqual([reportUrl]);
      expect(errors).toEqual([]);
      const shot = join(out, 'report-full.png');
      await opened.page.screenshot({ path: shot, fullPage: true });
      expect((await stat(shot)).size).toBeGreaterThan(10_000);
    } finally {
      await opened.close();
    }
  });

  it('saves and downloads review answers in the app', async () => {
    const opened = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    const page = opened.page;
    try {
      await page.goto(`${reportUrl}#review-queue`);
      await page.waitForSelector('html.ca-js');
      const first = page.locator('.ca-view fieldset.question').first();
      const findingId = await first.getAttribute('data-finding-id');
      await first.getByLabel('No').check();
      await expectText(page, '#review-status', 'Saved in this browser.');
      const stored = await page.evaluate(() =>
        Object.entries(localStorage).find(([k]) => k.startsWith('clear-a11y:answers:')),
      );
      expect(JSON.parse(stored?.[1] ?? '{}')).toEqual({ [findingId as string]: 'no' });

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download answers (JSON)' }).click(),
      ]);
      expect(download.suggestedFilename()).toBe('clear-a11y-review-answers.json');
      const exported = JSON.parse(await readFile((await download.path()) as string, 'utf-8'));
      expect(exported.answers).toContainEqual(expect.objectContaining({ findingId, answer: 'no' }));

      // Answers survive a reload.
      await page.reload();
      await page.waitForSelector('html.ca-js');
      expect(
        await page.locator(`fieldset[data-finding-id="${findingId}"]`).getByLabel('No').isChecked(),
      ).toBe(true);
    } finally {
      await opened.close();
    }
  });

  // Every view the sidebar and the Group switch reach (routes as formatRoute writes them), plus a
  // drill-in to a real problem group.
  it.each([
    '#findings',
    '#finding-1',
    '#review-queue',
    '#focus-paths',
    '#reading-order',
    '#pages',
    '#findings/wcag',
    '#findings/page',
    `#findings/problem/${encodeURIComponent(IMAGE_ALT)}`,
    `#findings/problem/${encodeURIComponent(READING_ORDER)}`,
  ])(
    'passes a full Clear A11Y scan of the %s view at desktop and 320 px',
    async (hash) => {
      const result = await scan({
        targets: [`${reportUrl}${hash}`],
        session,
        config: { viewports: DESKTOP_AND_REFLOW },
      });
      expect(result.pages[0]?.url).toBe(`${reportUrl}${hash}`);
      const summary = result.findings.map(
        (f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(summary).toEqual([]);
    },
    600_000,
  );

  it('passes a full Clear A11Y scan with the ⌘K palette open on results at desktop and 320 px', async () => {
    // `prepare` runs after every navigation (each viewport, state and engine page). Its errors
    // are swallowed by the runner, so record them: a palette that never opened scans nothing new.
    const failures: string[] = [];
    const openedAt = new Set<number>();
    const result = await scan({
      targets: [reportUrl],
      session,
      config: { viewports: DESKTOP_AND_REFLOW },
      prepare: async (page) => {
        try {
          await page.waitForSelector('html.ca-js');
          await page.locator('button.ca-search-btn').click();
          await page.locator('#ca-q').fill('image');
          await page.locator('#ca-opt-0').waitFor();
          openedAt.add(page.viewportSize()?.width ?? 0);
        } catch (err) {
          failures.push(err instanceof Error ? err.message : String(err));
        }
      },
    });
    expect(failures).toEqual([]);
    // Open at every viewport, not just one.
    expect([...openedAt].sort((a, b) => a - b)).toEqual(
      DESKTOP_AND_REFLOW.map((v) => v.width).sort((a, b) => a - b),
    );
    const summary = result.findings.map(
      (f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.viewport}]: ${f.message}`,
    );
    expect(result.errors).toEqual([]);
    expect(summary).toEqual([]);
  }, 600_000);

  it('is fully readable without JavaScript', async () => {
    const context = await session.browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 640 },
    });
    try {
      const page = await context.newPage();
      await page.goto(reportUrl);
      expect(await page.locator('article.finding:visible').count()).toBe(source.findings.length);
      expect(await page.locator('fieldset.question:visible').count()).toBeGreaterThan(0);
      expect(await page.locator('html.ca-js').count()).toBe(0);
      expect(await page.locator('#download-answers').isVisible()).toBe(false);
      const { width, overflowing } = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        // Name what sticks out, so a failure on another platform's fonts says what to fix.
        overflowing: Array.from(document.querySelectorAll('body *'))
          .map((el) => ({ el, right: el.getBoundingClientRect().right }))
          .filter(({ right }) => right > 320.5)
          .map(
            ({ el, right }) =>
              `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).trim().split(/\s+/).join('.')}` : ''} right=${right.toFixed(1)} "${(el.textContent ?? '').trim().slice(0, 40)}"`,
          )
          .slice(0, 10),
      }));
      if (width > 320) expect(overflowing).toEqual([]);
      expect(width).toBeLessThanOrEqual(320);
    } finally {
      await context.close();
    }
  });
});

async function expectText(
  page: import('@clear-a11y/browser').Page,
  selector: string,
  text: string,
): Promise<void> {
  await page.waitForFunction(
    ([sel, t]) => document.querySelector(sel as string)?.textContent?.includes(t as string),
    [selector, text],
    { timeout: 5_000 },
  );
}

/**
 * The retest report: scan the retest fixture's "before" page, swap in the fixed page at the same
 * URL, run `clear-a11y retest`, and scan the HTML report's "Since your last report" section.
 */
describe('HTML retest report dogfood (integration)', () => {
  let site: StaticServer;
  let reports: StaticServer;
  let session: BrowserSession;
  let reportUrl: string;
  let retested: ScanResult;

  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-retest-'));
    const pages = join(dir, 'site');
    await mkdir(pages);
    await cp(join(fixturesSiteDir(), 'retest', 'before.html'), join(pages, 'wishlist.html'));
    site = await startStaticServer({ root: pages });
    const io = {
      out: () => undefined,
      err: () => undefined,
      setExitCode: () => undefined,
      cwd: project,
    };
    const first = join(dir, 'first');
    // The engines the retest fixture is built for, so an engine added later can't change the count.
    const engines = ['--engines', 'static,keyboard,at'];
    await run(['scan', site.url('wishlist.html'), '--out', first, ...engines], io);
    await cp(join(fixturesSiteDir(), 'retest', 'after.html'), join(pages, 'wishlist.html'));
    const second = join(dir, 'second');
    await run(
      ['retest', join(first, 'report.json'), '--out', second, '--format', 'json,html', ...engines],
      io,
    );
    retested = JSON.parse(await readFile(join(second, 'report.json'), 'utf-8'));
    reports = await startStaticServer({ root: second });
    reportUrl = reports.url('report.html');
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
    await site?.close();
  });

  it('has a "Since your last report" section covering every status', async () => {
    expect(Object.values(retested.retest?.counts ?? {}).reduce((a, b) => a + b, 0)).toBe(7);
    const html = await (await fetch(reportUrl)).text();
    expect(html).toContain('id="since-last"');
    for (const status of [
      'Resolved',
      'Resolved differently',
      'Still open',
      'Changed',
      'Element removed',
    ])
      expect(html).toContain(`</span>${status}</span>`);
  });

  it.each(['', '#since-last'])(
    'passes a full Clear A11Y scan of "%s" at desktop and 320 px: zero findings',
    async (hash) => {
      const result = await scan({
        targets: [`${reportUrl}${hash}`],
        session,
        config: { viewports: DESKTOP_AND_REFLOW },
      });
      expect(result.pages[0]?.url).toBe(`${reportUrl}${hash}`);
      const summary = result.findings.map(
        (f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(summary).toEqual([]);
    },
    600_000,
  );
});

/** An empty report (no findings) still gets the app frame; it must pass too. */
describe('HTML empty report dogfood (integration)', () => {
  let reports: StaticServer;
  let session: BrowserSession;
  let reportUrl: string;

  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-empty-'));
    const empty: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0-test' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: ['http://127.0.0.1:4173/empty.html'],
      pages: [
        { url: 'http://127.0.0.1:4173/empty.html', viewport: 'desktop', states: ['default'] },
      ],
      findings: [],
      errors: [],
      summary: summarize([]),
    };
    await writeFile(join(dir, 'report.html'), toHtml(empty));
    reports = await startStaticServer({ root: dir });
    reportUrl = reports.url('report.html');
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
  });

  it.each(['', '#findings'])(
    'passes a full Clear A11Y scan of "%s" at desktop and 320 px: zero findings',
    async (hash) => {
      const result = await scan({
        targets: [`${reportUrl}${hash}`],
        session,
        config: { viewports: DESKTOP_AND_REFLOW },
      });
      expect(result.pages[0]?.url).toBe(`${reportUrl}${hash}`);
      const summary = result.findings.map(
        (f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(summary).toEqual([]);
    },
    600_000,
  );
});

/**
 * Recorded flows (ADR 0035): a report whose flows section shows a stopped flow with a partly
 * checked step (engines not run, replays skipped, skipped controls), a finished flow and one that
 * never started. Built from a result, like the empty report, so it needs no flow replay.
 */
describe('HTML flows report dogfood (integration)', () => {
  let reports: StaticServer;
  let session: BrowserSession;
  let reportUrl: string;

  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-flows-'));
    const base = 'http://127.0.0.1:4173';
    const findings = [
      createFinding({
        ruleId: 'static/image-alt',
        wcag: ['1.1.1'],
        tier: 'violation',
        confidence: 0.95,
        engine: 'engine-static',
        page: { url: `${base}/cart.html`, state: 'checkout/cart', viewport: 'desktop' },
        target: { selector: '#cart-thumb' },
        message: 'Images must have alternative text',
      }),
      createFinding({
        ruleId: 'static/link-name',
        wcag: ['2.4.4', '4.1.2'],
        tier: 'violation',
        confidence: 0.95,
        engine: 'engine-static',
        page: { url: `${base}/account.html`, state: 'sign-in/account', viewport: 'desktop' },
        target: { selector: '#account-icon' },
        message: 'Links must have discernible text',
      }),
    ];
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0-test' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [`${base}/cart.html`],
      pages: [
        { url: `${base}/cart.html`, viewport: 'desktop', states: ['checkout/cart'] },
        { url: `${base}/account.html`, viewport: 'desktop', states: ['sign-in/account'] },
      ],
      findings,
      errors: [],
      summary: summarize(findings),
      incompletePages: [
        {
          url: `${base}/cart.html`,
          state: 'checkout/cart',
          viewport: 'desktop',
          engine: 'engine-keyboard',
          reason: 'incomplete',
        },
      ],
      flows: [
        {
          id: 'checkout',
          name: 'Checkout as a guest',
          file: 'flows/checkout-as-a-guest.json',
          viewport: 'desktop',
          status: 'stopped',
          steps: [
            { step: 1, description: `go to ${base}/cart.html` },
            { step: 2, description: 'type into label "Password": ${secret:checkout-password}' },
            { step: 3, description: 'click button "Place order"' },
            { step: 4, description: 'scan "cart"' },
          ],
          stopped: { step: 5, reason: 'click button "Continue" failed: no element matched' },
          scans: [
            {
              step: 4,
              state: 'checkout/cart',
              status: 'scanned',
              url: `${base}/cart.html`,
              enginesNotRun: ['engine-keyboard', 'engine-states'],
              replaysSkipped:
                'step 3 (click button "Place order") presses a control whose name looks like it commits something; set "restore": "replay" in the flow file to replay it anyway',
              skippedControls: [
                { selector: '#pay-now-button-with-a-long-selector', name: 'Pay now' },
              ],
            },
            { step: 7, state: 'checkout/confirmation-page', status: 'not-scanned' },
          ],
        },
        {
          id: 'sign-in',
          name: 'Sign in',
          viewport: 'desktop',
          status: 'completed',
          steps: [
            { step: 1, description: `go to ${base}/account.html` },
            { step: 2, description: 'scan "account"' },
          ],
          scans: [
            {
              step: 2,
              state: 'sign-in/account',
              status: 'scanned',
              url: `${base}/account.html`,
            },
          ],
        },
        {
          id: 'admin',
          name: 'Admin',
          viewport: 'desktop',
          status: 'not-started',
          steps: [],
          stopped: { step: 0, reason: 'the environment variable ADMIN_PASSWORD is not set' },
          scans: [{ step: 3, state: 'admin/home', status: 'not-scanned' }],
        },
      ],
    };
    await writeFile(join(dir, 'report.html'), toHtml(result));
    reports = await startStaticServer({ root: dir });
    reportUrl = reports.url('report.html');
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
  });

  it.each(['', '#flows'])(
    'passes a full Clear A11Y scan of "%s" at desktop and 320 px: zero findings',
    async (hash) => {
      const result = await scan({
        targets: [`${reportUrl}${hash}`],
        session,
        config: { viewports: DESKTOP_AND_REFLOW },
      });
      expect(result.pages[0]?.url).toBe(`${reportUrl}${hash}`);
      const summary = result.findings.map(
        (f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(summary).toEqual([]);
    },
    600_000,
  );

  it('fits 320 px without JavaScript', async () => {
    const context = await session.browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 640 },
    });
    try {
      const page = await context.newPage();
      await page.goto(reportUrl);
      expect(await page.locator('#flows .flow:visible').count()).toBe(3);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(320);
    } finally {
      await context.close();
    }
  });
});
