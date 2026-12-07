import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pairing, startBridge, type Bridge } from '@clear-a11y/bridge';
import type { Finding } from '@clear-a11y/core';
import { explainRule } from '@clear-a11y/knowledge/browser';
import { scanLivePage } from '@clear-a11y/runner';
import type { StaticServer } from '@clear-a11y/test-utils';
import type { Page } from 'playwright';
import {
  connectAndPair,
  launchWithExtension,
  LOCAL_TEST_CONFIG,
  openPanel,
  openTab,
  scanFromPanel,
  serveFixtures,
  tabIdFor,
  type LaunchedExtension,
} from './support/extension.js';

// Solo: fixtures/expected/static/img-missing-alt.json (engine-static, static/image-alt).
const SOLO_FIXTURE = 'static/img-missing-alt.html';
const SOLO_RULE = 'static/image-alt';
// Local: fixtures/expected/keyboard/focus-order-backward.json (engine-keyboard, with a focus path).
const LOCAL_FIXTURE = 'keyboard/focus-order-backward.html';
const LOCAL_RULE = 'keyboard/focus-order-backward';

const NARROW = { width: 320, height: 640 };

function describeFinding(f: Finding): string {
  return `${f.tier} ${f.ruleId} [${f.wcag.join(',')}] (${f.page.viewport}) ${f.target.selector}: ${f.message}`;
}

/**
 * Practice what we test: the extension's panel, filled with real results, must pass a Clear A11Y
 * scan with zero `violation` findings, at its normal width and at 320 CSS px.
 */
async function expectNoViolations(panel: Page, label: string): Promise<void> {
  const result = await scanLivePage(panel, { interactive: false });
  const lines = result.findings.map(describeFinding);
  if (lines.length > 0)
    console.log(`Dogfood findings for the panel (${label}):\n${lines.join('\n')}`);
  expect(result.errors, label).toEqual([]);
  expect(
    lines.filter((l) => l.startsWith('violation ')),
    label,
  ).toEqual([]);
}

async function expectNoViolationsAtBothWidths(panel: Page, label: string): Promise<void> {
  const original = panel.viewportSize();
  await expectNoViolations(panel, label);
  await panel.setViewportSize(NARROW);
  try {
    await expectNoViolations(panel, `${label}, 320px`);
  } finally {
    if (original) await panel.setViewportSize(original);
  }
}

/** Selects the finding with `ruleId` in the list and waits for its details. */
async function selectFinding(panel: Page, ruleId: string): Promise<void> {
  const title = explainRule(ruleId)?.title ?? ruleId;
  await panel
    .getByRole('region', { name: 'Results' })
    .getByRole('list')
    .getByRole('button', { name: title })
    .first()
    .click();
  await panel
    .getByRole('region', { name: 'Details' })
    .getByRole('heading', { level: 3, name: title })
    .waitFor();
}

describe('extension panel dogfood (integration)', () => {
  let ext: LaunchedExtension;
  let bridge: Bridge;
  let outDir: string;
  let fixtures: StaticServer;

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'clear-a11y-extension-dogfood-'));
    fixtures = await serveFixtures();
    ext = await launchWithExtension();
    bridge = await startBridge({
      port: 0,
      pairing: new Pairing({ code: 'TESTCODE' }),
      extensionIds: [ext.id],
      outDir,
      config: LOCAL_TEST_CONFIG,
    });
  });

  afterAll(async () => {
    await ext?.close();
    await bridge?.close();
    await fixtures?.close();
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  it('the empty panel has zero violations', async () => {
    const url = fixtures.url(SOLO_FIXTURE);
    await openTab(ext.context, url);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    const panel = await openPanel(ext.context, ext.id, tabId, url);
    await expectNoViolationsAtBothWidths(panel, 'empty');
    await panel.close();
  });

  it('the panel with a Solo result and its details has zero violations', async () => {
    const url = fixtures.url(SOLO_FIXTURE);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    const panel = await openPanel(ext.context, ext.id, tabId, url);
    await scanFromPanel(panel);
    await selectFinding(panel, SOLO_RULE);
    await panel.getByRole('button', { name: 'Download report (JSON)', exact: true }).waitFor();
    await expectNoViolationsAtBothWidths(panel, 'Solo result');
    await panel.close();
  });

  it('the panel with a Local result, a focus path and both exports has zero violations', async () => {
    const url = fixtures.url(LOCAL_FIXTURE);
    await openTab(ext.context, url);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    const panel = await openPanel(ext.context, ext.id, tabId, url);
    await connectAndPair(panel, bridge.port, 'TEST-CODE');

    const interactive = panel.getByRole('checkbox', { name: 'Interactive checks on this site' });
    await interactive.click();
    await expect.poll(() => interactive.isChecked(), { timeout: 15_000 }).toBe(true);
    await scanFromPanel(panel);

    await selectFinding(panel, LOCAL_RULE);
    const details = panel.getByRole('region', { name: 'Details' });
    await details.getByRole('heading', { level: 4, name: 'Focus path' }).waitFor();
    await details.getByRole('button', { name: 'Show focus path', exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Download report (JSON)', exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Download report (HTML)', exact: true }).waitFor();
    await panel.getByRole('region', { name: 'Results' }).getByText('Saved to').waitFor();

    await expectNoViolationsAtBothWidths(panel, 'Local result');
  });
});
