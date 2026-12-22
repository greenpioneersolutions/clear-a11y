import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStaticServer, type StaticServer } from '@clear-a11y/browser';
import {
  expectFinding,
  expectNoFinding,
  fixtureHarness,
  fixturesSiteDir,
} from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'at/link-same-name-different-destination';

const scanUrls = (targets: string[]) =>
  scan({
    targets,
    only: ['at'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });

const scanPages = async (...pages: string[]) => {
  const base = await harness.baseUrl();
  return scanUrls(pages.map((p) => new URL(p, base).href));
};

const set = ['index.html', 'ghent.html', 'leeds.html'].map((p) => `at/link-destination/${p}`);

describe('link destinations as evidence (integration, #195 item 5)', () => {
  it('names the headings of two different destinations and keeps the question', async () => {
    const result = await scanPages(...set);
    const f = expectFinding(result.findings, { ruleId: RULE, selector: '#contact-ghent' });
    expect(f.tier).toBe('needs-review');
    expect(f.engine).toBe('engine-at');
    expect(f.question).toMatch(/open pages headed "Ghent office" and "Leeds office"\. .*\?$/);
    expect(f.fix).toContain('"Ghent office" and "Leeds office"');
    const pages = f.evidence.data?.['destinationPages'] as { heading?: string; title: string }[];
    expect(pages.map((p) => p.heading)).toEqual(['Ghent office', 'Leeds office']);
    expect(pages.map((p) => p.title)).toEqual([
      'Ghent office – Northwind Offices',
      'Leeds office – Northwind Offices',
    ]);
    expect(result.findings.filter((x) => x.ruleId === RULE)).toHaveLength(1);
  });

  it('asks the plain question when the destinations were not scanned', async () => {
    const result = await scanPages(set[0] as string);
    const f = expectFinding(result.findings, { ruleId: RULE, selector: '#contact-ghent' });
    expect(f.evidence.data?.['destinationPages']).toBeUndefined();
    expect(f.question).toMatch(/serve the same purpose\?$/);
  });

  describe('when both links open the same page', () => {
    let dir = '';
    let server: StaticServer | undefined;

    beforeAll(async () => {
      // The same offices page, but its two "Contact us" links open one page at two addresses:
      // leeds.html is a copy of ghent.html (same title, heading and content).
      dir = await mkdtemp(join(tmpdir(), 'clear-a11y-link-destination-'));
      const from = join(fixturesSiteDir(), 'at', 'link-destination');
      await copyFile(join(from, 'index.html'), join(dir, 'index.html'));
      await copyFile(join(from, 'ghent.html'), join(dir, 'ghent.html'));
      await copyFile(join(from, 'ghent.html'), join(dir, 'leeds.html'));
      server = await startStaticServer({ root: dir });
    });

    afterAll(async () => {
      await server?.close();
      if (dir) await rm(dir, { recursive: true, force: true });
    });

    it('settles the question and lists it as resolved by the runner', async () => {
      const s = server as StaticServer;
      const result = await scanUrls(
        ['index.html', 'ghent.html', 'leeds.html'].map((p) => s.url(`/${p}`)),
      );
      expectNoFinding(result.findings, { ruleId: RULE });
      const settled = (result.resolved ?? []).filter((r) => r.finding.ruleId === RULE);
      expect(settled).toHaveLength(1);
      expect(settled[0]?.resolvedBy).toMatchObject({
        engine: 'runner',
        selector: '#contact-ghent',
        evidence: { data: { mechanism: 'same-destination-page' } },
      });
    });
  });
});
