import { join } from 'node:path';
import { startStaticServer } from '@clear-a11y/browser';
import { readNavigationJumps } from '@clear-a11y/engine-at/screen-reader-nav';
import { expectFinding, fixtureHarness, fixturesExternalDir } from '@clear-a11y/test-utils';
import { createScanner, type Scanner } from '../src/index.js';

const harness = fixtureHarness();
let scanner: Scanner;

beforeAll(async () => {
  scanner = await createScanner({
    only: ['static', 'keyboard', 'at'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
});
afterAll(async () => {
  await scanner.close();
  await harness.close();
});

const scanPage = async (path: string) =>
  scanner.scanUrl(new URL(path, await harness.baseUrl()).href);

const navigationPasses = (
  passes: readonly { engine: string; evidence?: { data?: Record<string, unknown> } }[] = [],
) =>
  passes.filter(
    (p) =>
      p.engine === 'runner' &&
      ['heading-navigation', 'main-navigation'].includes(String(p.evidence?.data?.['mechanism'])),
  );

describe('screen reader navigation past the repeated block (integration, #206 lead 1)', () => {
  it('reads where "next heading" and "next main landmark" land from the top', async () => {
    const opened = await harness.open('keyboard/skip-heading-in-menu-ok.html');
    try {
      const jumps = await readNavigationJumps(opened.page);
      expect(jumps.headings.map((j) => j.press)).toEqual([1, 2]);
      expect(jumps.headings[0]?.phrase).toContain('Shop by category');
      expect(jumps.headings[1]?.phrase).toContain('New this week');
      expect(jumps.main).toBeNull();
    } finally {
      await opened.close();
    }
  });

  it('asks when the only heading after the start of the block is inside the menu', async () => {
    const result = await scanPage('keyboard/skip-heading-in-menu.html');
    const f = expectFinding(result.findings, { ruleId: 'keyboard/skip-link-missing' });
    expect(f).toMatchObject({
      tier: 'needs-review',
      engine: 'runner',
      target: { selector: '#site-header' },
    });
    expect(f.evidence.data?.['menuHeadings']).toEqual(['Shop by category']);
    expect(f.question?.endsWith('?')).toBe(true);
    expect(result.findings.filter((x) => x.wcag.includes('2.4.1'))).toHaveLength(1);
    expect(navigationPasses(result.passes)).toEqual([]);
  });

  it('records a heading-navigation pass when the second heading starts the content', async () => {
    const result = await scanPage('keyboard/skip-heading-in-menu-ok.html');
    expect(result.findings.filter((x) => x.wcag.includes('2.4.1'))).toEqual([]);
    const [pass] = navigationPasses(result.passes);
    expect(pass).toMatchObject({
      ruleId: 'keyboard/skip-link-missing',
      wcag: ['2.4.1'],
      selector: 'html',
      evidence: { data: { mechanism: 'heading-navigation', presses: 2 } },
    });
  });

  it('records a pass for a table menu with a heading after it, and none for a page with a main after the menu', async () => {
    const table = await scanPage('keyboard/skip-link-missing-layout-nav-ok.html');
    expect(navigationPasses(table.passes)).toHaveLength(1);
    // A main landmark after the menu: keyboard counts it, so the step presses nothing.
    const main = await scanPage('keyboard/skip-link-missing-main-after-nav-ok.html');
    expect(navigationPasses(main.passes)).toEqual([]);
    expect(main.findings.filter((x) => x.wcag.includes('2.4.1'))).toEqual([]);
  });
});

describe('collapsible block toggles named "repeated content" (ACT 3e12e1, integration)', () => {
  const examples = [
    // Passed Example 2: a button that hides the menu and an aside.
    '01ade7567b9b4be243f4b693e30071596c2f515f',
    // Passed Example 4: the same kind of button, shown only when it has focus.
    '61c51eb3361b472d8bd7cecd205db7bf895f484f',
  ];

  it('presses the toggle and records a pass for it', async () => {
    const server = await startStaticServer({
      root: join(fixturesExternalDir(), 'act-rules', 'site'),
    });
    const act = await createScanner({
      only: ['keyboard'],
      states: false,
      config: {
        output: { screenshots: false },
        viewports: [{ name: 'desktop', width: 1280, height: 800 }],
      },
    });
    try {
      for (const id of examples) {
        const result = await act.scanUrl(
          server.url(`/WAI/content-assets/wcag-act-rules/testcases/3e12e1/${id}.html`),
        );
        const mechanisms = (result.passes ?? [])
          .filter((p) => p.wcag.includes('2.4.1'))
          .map((p) => p.evidence?.data?.['mechanism']);
        expect(mechanisms, id).toContain('toggle');
      }
    } finally {
      await act.close();
      await server.close();
    }
  });
});
