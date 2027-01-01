import { join } from 'node:path';
import {
  expectFinding,
  fixtureHarness,
  fixturesExternalDir,
  startStaticServer,
} from '@clear-a11y/test-utils';
import type { Finding } from '@clear-a11y/core';
import { consistencyRules, offlineEgress, scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scanUrls = (urls: string[], offlineOrigin?: string) =>
  scan({
    targets: urls,
    // W3C BAD's pages load W3C's analytics: refuse everything but the local server.
    ...(offlineOrigin ? { egress: offlineEgress(offlineOrigin) } : {}),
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

const RULES = new Set(consistencyRules.map((r) => r.id));
const consistency = (findings: readonly Finding[]) => findings.filter((f) => RULES.has(f.ruleId));
const set = (dir: string, ...pages: string[]) => pages.map((p) => `${dir}/${p}`);

describe('consistency across pages (integration, #119)', () => {
  it('reports navigation in a different order on the page that has it (3.2.3)', async () => {
    const result = await scanPages(
      ...set('wcag/3-2-3-consistent-navigation', 'index.html', 'products.html'),
    );
    const finding = expectFinding(result.findings, {
      ruleId: 'at/navigation-order-inconsistent',
      selector: '#site-nav',
    });
    expect(finding.tier).toBe('likely');
    expect(finding.engine).toBe('runner');
    expect(finding.page.url).toMatch(/products\.html$/);
    expect(finding.evidence.data?.['order']).toEqual(['Products', 'Contact', 'Home', 'Delivery']);
    expect(consistency(result.findings)).toHaveLength(1);
  });

  it('reports the same link named differently on another page (3.2.4)', async () => {
    const result = await scanPages(
      ...set('wcag/3-2-4-consistent-identification', 'index.html', 'products.html'),
    );
    const finding = expectFinding(result.findings, {
      ruleId: 'at/identification-inconsistent',
      selector: '#basket-link',
    });
    expect(finding.tier).toBe('likely');
    expect(finding.page.url).toMatch(/products\.html$/);
    expect(finding.evidence.data).toMatchObject({
      name: 'Your bag (2 items)',
      referenceName: 'Basket (2 items)',
    });
  });

  it('asks about the same icon named differently, and a repeated control with no name', async () => {
    const icons = await scanPages(...set('at/icon-name-inconsistent', 'index.html', 'offers.html'));
    const icon = expectFinding(icons.findings, {
      ruleId: 'at/icon-name-inconsistent',
      selector: '#search-button',
    });
    expect(icon.tier).toBe('needs-review');
    expect(icon.page.url).toMatch(/offers\.html$/);

    const unnamed = await scanPages(
      ...set('at/repeated-control-unnamed', 'index.html', 'news.html'),
    );
    const findings = unnamed.findings.filter((f) => f.ruleId === 'at/repeated-control-unnamed');
    expect(findings.map((f) => f.target.selector)).toEqual(['#basket-link', '#basket-link']);
    expect(findings.every((f) => f.tier === 'needs-review')).toBe(true);
  });

  it('reports help that moves from the header to the footer (3.2.6)', async () => {
    const result = await scanPages(
      ...set('wcag/3-2-6-consistent-help', 'index.html', 'products.html'),
    );
    const finding = expectFinding(result.findings, {
      ruleId: 'at/help-order-inconsistent',
      selector: '#help-link',
    });
    expect(finding.page.url).toMatch(/products\.html$/);
    expect(finding.evidence.data).toMatchObject({ difference: 'region' });
  });

  it('reports German help, named only in German, that moves to the header (3.2.6, #506)', async () => {
    const result = await scanPages(
      ...set('wcag/3-2-6-consistent-help-de', 'index.html', 'produkte.html'),
    );
    const finding = expectFinding(result.findings, {
      ruleId: 'at/help-order-inconsistent',
      selector: '#kontakt-link',
    });
    expect(finding.page.url).toMatch(/produkte\.html$/);
    expect(finding.evidence.data).toMatchObject({ help: 'Kontakt', difference: 'region' });
    expect(consistency(result.findings)).toHaveLength(1);
  });

  it('reports a phone number shown as text that moves to the header (3.2.6, #506)', async () => {
    const result = await scanPages(
      ...set('wcag/3-2-6-consistent-help-fr', 'index.html', 'produits.html'),
    );
    const finding = expectFinding(result.findings, {
      ruleId: 'at/help-order-inconsistent',
      selector: '#telephone',
    });
    expect(finding.page.url).toMatch(/produits\.html$/);
    expect(finding.evidence.data).toMatchObject({
      help: '+33 1 99 00 12 34',
      difference: 'region',
      where: ['before-main'],
      referenceWhere: ['after-main'],
    });
    expect(consistency(result.findings)).toHaveLength(1);
  });

  it('finds nothing on the correct-pattern sets', async () => {
    for (const pages of [
      set('wcag/3-2-3-consistent-navigation-ok', 'index.html', 'products.html'),
      set('wcag/3-2-4-consistent-identification-ok', 'index.html', 'products.html'),
      set('wcag/3-2-6-consistent-help-ok', 'index.html', 'products.html'),
      set('wcag/3-2-6-consistent-help-de-ok', 'index.html', 'produkte.html'),
      set('at/icon-name-inconsistent-ok', 'index.html', 'offers.html'),
      set('at/repeated-control-unnamed-ok', 'index.html', 'news.html'),
    ]) {
      const result = await scanPages(...pages);
      expect(consistency(result.findings), pages[0]).toEqual([]);
    }
  });

  it('asks about W3C BAD\'s unnamed image menu on every "before" page, and finds nothing on "after"', async () => {
    const server = await startStaticServer({
      root: join(fixturesExternalDir(), 'w3c-bad', 'site'),
    });
    try {
      const pages = (folder: string) =>
        ['home', 'news', 'tickets', 'survey'].map((p) =>
          server.url(`/WAI/demos/bad/${folder}/${p}.html`),
        );
      const before = consistency((await scanUrls(pages('before'), server.origin)).findings);
      expect(before.every((f) => f.ruleId === 'at/repeated-control-unnamed')).toBe(true);
      expect(before.map((f) => f.page.url.split('/').pop()).sort()).toEqual([
        'home.html',
        'news.html',
        'survey.html',
        'tickets.html',
      ]);
      expect(consistency((await scanUrls(pages('after'), server.origin)).findings)).toEqual([]);
    } finally {
      await server.close();
    }
  }, 240_000);
});
