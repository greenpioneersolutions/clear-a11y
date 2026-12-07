import { readFile } from 'node:fs/promises';
import { PINNED_EXTENSION_ID } from '@clear-a11y/bridge/protocol';
import { ScanResultSchema } from '@clear-a11y/core';
import { explainRule } from '@clear-a11y/knowledge/browser';
import type { StaticServer } from '@clear-a11y/test-utils';
import type { Page } from 'playwright';
import {
  launchWithExtension,
  openPanel,
  openTab,
  scanFromPanel,
  serveFixtures,
  tabIdFor,
  violationCount,
  type LaunchedExtension,
} from './support/extension.js';

// fixtures/expected/static/img-missing-alt.json: engine-static finds #hero (axe image-alt, 1.1.1).
const FIXTURE = 'static/img-missing-alt.html';
const RULE_ID = 'static/image-alt';

/**
 * Solo mode: the built extension in Playwright Chromium, no bridge. The panel scans a fixture tab
 * with the static engine bundled in the extension, lists the finding, draws it on the page and
 * exports the result as JSON.
 */
describe('extension Solo mode (integration)', () => {
  let ext: LaunchedExtension;
  let fixtures: StaticServer;
  let page: Page;
  let panel: Page;
  let url: string;

  beforeAll(async () => {
    fixtures = await serveFixtures();
    ext = await launchWithExtension();
    url = fixtures.url(FIXTURE);
    page = await openTab(ext.context, url);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    panel = await openPanel(ext.context, ext.id, tabId, url);
  });

  afterAll(async () => {
    await ext?.close();
    await fixtures?.close();
  });

  it('loads with the pinned extension ID (the manifest key works)', () => {
    expect(ext.id).toBe(PINNED_EXTENSION_ID);
  });

  it('starts in Solo mode', async () => {
    await panel.getByText('Solo: checks run in this extension', { exact: true }).waitFor();
  });

  it('scans the tab and lists the violation', async () => {
    const summary = await scanFromPanel(panel);
    expect(violationCount(summary)).toBeGreaterThanOrEqual(1);

    const title = explainRule(RULE_ID)?.title ?? RULE_ID;
    const list = panel.getByRole('region', { name: 'Results' }).getByRole('list');
    await expect.poll(() => list.getByRole('button', { name: title }).count()).toBeGreaterThan(0);
  });

  it('"Show on page" draws the overlay on the fixture page', async () => {
    const title = explainRule(RULE_ID)?.title ?? RULE_ID;
    await panel
      .getByRole('region', { name: 'Results' })
      .getByRole('list')
      .getByRole('button', { name: title })
      .first()
      .click();
    const details = panel.getByRole('region', { name: 'Details' });
    await details.getByRole('heading', { level: 3, name: title }).waitFor();
    await details.getByRole('button', { name: 'Show on page', exact: true }).click();

    await expect
      .poll(() => page.locator('[data-clear-a11y-overlay]').count(), { timeout: 15_000 })
      .toBeGreaterThan(0);
    // No overlay error in the details' live region.
    expect(((await details.getByRole('status').textContent()) ?? '').trim()).toBe('');
  });

  it('"Download report (JSON)" saves a valid ScanResult', async () => {
    const [download] = await Promise.all([
      panel.waitForEvent('download', { timeout: 30_000 }),
      panel.getByRole('button', { name: 'Download report (JSON)', exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^clear-a11y-127\.0\.0\.1-\d+-\d{8}-\d{4}\.json$/);
    const file = await download.path();
    const result = ScanResultSchema.parse(JSON.parse(await readFile(file, 'utf8')) as unknown);
    expect(result.tool.name).toBe('clear-a11y-extension');
    expect(result.targets).toEqual([url]);
    const finding = result.findings.find((f) => f.ruleId === RULE_ID);
    expect(finding).toMatchObject({ tier: 'violation', engine: 'engine-static' });
    expect(finding?.target.selector).toContain('#hero');
  });
});
