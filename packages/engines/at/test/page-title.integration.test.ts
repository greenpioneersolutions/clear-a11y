import type { Finding } from '@clear-a11y/core';
import { expectFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { createAtEngine } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scan = async (path: string): Promise<Finding[]> =>
  createAtEngine().run((await harness.open(path)).ctx);

const titleFindings = (findings: Finding[]) =>
  findings.filter((f) => f.ruleId.startsWith('at/page-title-'));

describe('engine-at page titles (2.4.2, #203)', () => {
  it('finds a framework default title and an unfilled template token', async () => {
    const def = expectFinding(await scan('at/page-title-default.html'), {
      ruleId: 'at/page-title-default',
      selector: 'title',
    });
    expect(def.tier).toBe('likely');
    expect(def.evidence.data?.['kind']).toBe('framework-default');

    const token = expectFinding(await scan('at/page-title-default-token.html'), {
      ruleId: 'at/page-title-default',
      selector: 'title',
    });
    expect(token.evidence.data?.['matched']).toBe('{{ pageTitle }}');
  });

  it('finds a first <title> that fits the page less well than a later one', async () => {
    const findings = titleFindings(await scan('at/page-title-multiple.html'));
    expect(findings.map((f) => f.ruleId)).toEqual(['at/page-title-multiple']);
    expect(findings[0]?.evidence.data?.['used']).toBe('Delivery and returns – Northwind Gardens');
  });

  it('finds an inner page titled with only the site name, from the logo or the heading', async () => {
    const logo = expectFinding(await scan('at/page-title-site-name-only.html'), {
      ruleId: 'at/page-title-site-name-only',
      selector: 'title',
    });
    expect(logo.evidence.data?.['basis']).toBe('site-name');
    const heading = expectFinding(await scan('at/page-title-site-name-only-heading.html'), {
      ruleId: 'at/page-title-site-name-only',
      selector: 'title',
    });
    expect(heading.evidence.data?.['basis']).toBe('heading-site-part');
  });

  it('passes real titles, a leftover second title, SVG titles and the home page', async () => {
    for (const page of [
      'at/page-title-default-ok.html',
      'at/page-title-multiple-ok.html',
      'at/page-title-site-name-only-ok.html',
      'at/page-title-site-name-only-home-ok.html',
    ]) {
      expect(titleFindings(await scan(page)), page).toEqual([]);
    }
  });

  it('reads the title once, in the default state', async () => {
    const { ctx } = await harness.open('at/page-title-default.html');
    const findings = await createAtEngine().run({ ...ctx, state: 'dialog:open#x' });
    expect(titleFindings(findings)).toEqual([]);
  });
});
