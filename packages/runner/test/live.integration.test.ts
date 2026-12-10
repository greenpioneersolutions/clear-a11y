import { launchBrowser, memoryArtifactSink, type BrowserSession } from '@clear-a11y/browser';
import { fixtureHarness } from '@clear-a11y/test-utils';
import { scanLivePage } from '../src/index.js';

const harness = fixtureHarness();
let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
  await harness.close();
});

const urlOf = async (path: string) => new URL(path, await harness.baseUrl()).href;

// A context like a Playwright test's: no bypassCSP, no reduced motion, the test's own viewport.
const userContext = () => session.browser.newContext({ viewport: { width: 1280, height: 720 } });

describe('scanLivePage (integration)', () => {
  it('scans the live page in place, in its current state, without navigating it', async () => {
    const context = await userContext();
    const page = await context.newPage();
    await page.goto(await urlOf('static/button-no-name.html'));
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<img id="added-later" src="data:,">');
    });
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);

    const result = await scanLivePage(page, { state: 'after-edit' });

    expect(result.viewport).toEqual({ name: '1280x720', width: 1280, height: 720 });
    expect(result.pages).toEqual([
      expect.objectContaining({ url: page.url(), viewport: '1280x720', states: ['after-edit'] }),
    ]);
    const rules = result.findings.map((f) => `${f.ruleId} ${f.target.selector}`);
    expect(rules, rules.join('\n')).toContain('static/image-alt #added-later');
    expect(result.findings.some((f) => f.ruleId === 'static/button-name')).toBe(true);
    expect(result.findings.every((f) => f.page.state === 'after-edit')).toBe(true);
    // Only in-place engines ran: nothing that tabs, clicks or resizes.
    for (const f of result.findings) expect(['engine-static', 'engine-voice']).toContain(f.engine);
    expect(context.pages()).toHaveLength(1);
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(
      before,
    );
    expect(await page.$('#added-later')).not.toBeNull();
    await context.close();
  });

  it('takes no screenshots on the live page with screenshotsInPlace: false', async () => {
    const context = await userContext();
    const page = await context.newPage();
    await page.goto(await urlOf('static/img-missing-alt.html'));

    // Control: by default the same scan saves a crop of the finding.
    const shot = memoryArtifactSink();
    const withShots = await scanLivePage(page, { only: ['static'], artifacts: shot });
    expect(shot.files.size).toBeGreaterThan(0);
    expect(withShots.findings.some((f) => f.evidence.screenshot)).toBe(true);

    const none = memoryArtifactSink();
    const result = await scanLivePage(page, {
      only: ['static'],
      artifacts: none,
      screenshotsInPlace: false,
    });
    expect(result.findings.map((f) => f.ruleId)).toContain('static/image-alt');
    expect(none.files.size).toBe(0);
    expect(result.findings.every((f) => !f.evidence.screenshot)).toBe(true);
    await context.close();
  });

  it('runs axe on a page whose CSP forbids inline scripts', async () => {
    const context = await userContext();
    const page = await context.newPage();
    await page.goto(await urlOf('static/strict-csp.html'));
    const result = await scanLivePage(page, { only: ['static'] });
    expect(result.errors).toEqual([]);
    expect(result.findings.map((f) => `${f.ruleId} ${f.target.selector}`)).toContain(
      'static/image-alt #gallery-photo',
    );
    await context.close();
  });

  it('runs interactive engines on a new tab of the same context, leaving the live page alone', async () => {
    const context = await userContext();
    const page = await context.newPage();
    await page.goto(await urlOf('keyboard/focus-order-backward.html'));
    await page.focus('#first-name');
    await context.addCookies([{ name: 'seen', value: '1', url: page.url() }]);

    const result = await scanLivePage(page, { only: ['keyboard'], interactive: true });

    expect(result.findings.map((f) => f.ruleId)).toContain('keyboard/focus-order-backward');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('first-name');
    expect(context.pages()).toEqual([page]);
    expect(await context.cookies()).toEqual([expect.objectContaining({ name: 'seen' })]);
    await context.close();
  });

  it('leaves interactive engines off unless asked', async () => {
    const context = await userContext();
    const page = await context.newPage();
    await page.goto(await urlOf('keyboard/focus-order-backward.html'));
    const result = await scanLivePage(page, { only: ['keyboard'] });
    expect(result.findings).toEqual([]);
    await context.close();
  });
});
