import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scanPages = async (...pages: string[]) => {
  const base = await harness.baseUrl();
  return scan({
    targets: pages.map((p) => new URL(p, base).href),
    only: ['at'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
};

const set = (dir: string) =>
  ['index.html', 'delivery.html', 'returns.html'].map((p) => `at/${dir}/${p}`);

interface LinkEvidence {
  page: string;
  links: { text: string; from: string[]; pageCount: number }[];
}

describe('what other pages call a page (integration, #203 lead 2)', () => {
  it('asks about a title that shares no word with the links to its page', async () => {
    const result = await scanPages(...set('page-title-unlike-links'));
    const finding = expectFinding(result.findings, {
      ruleId: 'at/page-title-unlike-links',
      selector: 'title',
    });
    expect(finding.tier).toBe('needs-review');
    expect(finding.engine).toBe('runner');
    expect(finding.page.url).toMatch(/page-title-unlike-links\/returns\.html$/);
    expect(finding.evidence.data?.['suggestedTitle']).toBe('Returns and refunds');
    const [entry] = finding.evidence.data?.['incomingLinks'] as LinkEvidence[];
    expect(entry?.links.map((l) => [l.text, l.pageCount])).toEqual([['Returns and refunds', 2]]);
    expect(finding.question?.endsWith('?')).toBe(true);
    expect(result.findings.filter((f) => f.ruleId === 'at/page-title-unlike-links')).toHaveLength(
      1,
    );
  });

  it('accepts titles that start with what links call the page', async () => {
    const result = await scanPages(...set('page-title-unlike-links-ok'));
    expectNoFinding(result.findings, { ruleId: 'at/page-title-unlike-links' });
  });

  it('adds the links to a shared-title question for each page, without a second question', async () => {
    const result = await scanPages(...set('page-title-duplicate'));
    const finding = expectFinding(result.findings, { ruleId: 'at/page-title-duplicate' });
    const entries = finding.evidence.data?.['incomingLinks'] as LinkEvidence[];
    expect(entries.map((e) => e.page.replace(/^.*\//, ''))).toEqual([
      'delivery.html',
      'returns.html',
    ]);
    expect(entries.map((e) => e.links.map((l) => l.text))).toEqual([['Delivery'], ['Returns']]);
    expect(finding.question).toMatch(/^Links on other pages of this scan call /);
    expectNoFinding(result.findings, { ruleId: 'at/page-title-unlike-links' });
  });
});
