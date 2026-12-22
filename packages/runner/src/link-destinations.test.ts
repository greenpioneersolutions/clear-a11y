import { createFinding, type Finding } from '@clear-a11y/core';
import {
  compareDestinations,
  DIFFERENT_PAGES_CONFIDENCE,
  documentKey,
  haveDifferentHeadings,
  indexViews,
  isSamePage,
  linkDestinationPass,
  suggestedLinkTexts,
} from './link-destinations.js';
import type { PageTitleView } from './page-titles.js';

const BASE = 'https://shop.test';

const view = (
  path: string,
  title: string,
  heading?: string,
  contentKey?: string,
): PageTitleView => ({
  url: `${BASE}${path}`,
  viewport: 'desktop',
  title,
  ...(heading ? { heading } : {}),
  ...(contentKey ? { contentKey } : {}),
});

const sameName = (destinations: string[], name = 'Contact us'): Finding =>
  createFinding({
    ruleId: 'at/link-same-name-different-destination',
    wcag: ['2.4.4'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-at',
    page: { url: `${BASE}/offices`, state: 'default', viewport: 'desktop' },
    target: { selector: '#contact-1', role: 'link', name },
    message: `2 links are all named "${name}", have the same context, and go to 2 different URLs.`,
    question: `Do the 2 links named "${name}" lead to pages that serve the same purpose?`,
    fix: 'Name each link for where it goes.',
    evidence: {
      data: {
        linkText: name,
        destinations: destinations.map((d) => `${BASE}${d}`),
        context: 'heading: Our offices',
        links: ['#contact-1', '#contact-2'],
      },
    },
  });

const generic = (destinations: string[], selector = '#more-1'): Finding =>
  createFinding({
    ruleId: 'at/link-text-generic',
    wcag: ['2.4.4'],
    tier: 'likely',
    confidence: 0.85,
    engine: 'engine-at',
    page: { url: `${BASE}/news`, state: 'default', viewport: 'desktop' },
    target: { selector, role: 'link', name: 'Read more' },
    message: '2 links are all named "Read more" but go to 2 different places.',
    fix: 'Make each link text say where it goes.',
    evidence: {
      data: {
        linkText: 'Read more',
        destinations: destinations.map((d) => `${BASE}${d}`),
        links: ['#more-1', '#more-2'],
      },
    },
  });

const unclear = (destination: string): Finding =>
  createFinding({
    ruleId: 'at/link-purpose-unclear',
    wcag: ['2.4.4'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-at',
    page: { url: `${BASE}/news`, state: 'default', viewport: 'desktop' },
    target: { selector: '#arrow', role: 'link', name: '»' },
    message: 'The link\'s name "»" has no letters or digits.',
    fix: 'Give the link text that says where it goes.',
    evidence: { data: { linkText: '»', reason: 'symbols', destination } },
  });

const other = (): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: `${BASE}/offices` },
    target: { selector: 'img' },
    message: 'Image has no alt.',
  });

const ghent = view('/offices/ghent', 'Ghent office – Northwind', 'Ghent office', 'a1');
const leeds = view('/offices/leeds', 'Leeds office – Northwind', 'Leeds office', 'b2');
const hours = view('/hours', 'Opening hours – Northwind', 'Opening hours', 'c3');
const hoursCopy = view('/opening-hours', 'Opening hours – Northwind', 'Opening hours', 'c3');

describe('documentKey', () => {
  it('drops the fragment, an index file, a trailing slash and tracking parameters', () => {
    expect(documentKey('https://A.test/help/index.html#top')).toBe('https://a.test/help');
    expect(documentKey('https://a.test/help/?utm_source=x&b=2&a=1')).toBe(
      'https://a.test/help?a=1&b=2',
    );
    expect(documentKey('https://a.test/')).toBe('https://a.test/');
  });

  it('keeps parameters that change the page', () => {
    expect(documentKey('https://a.test/list?page=2')).not.toBe(
      documentKey('https://a.test/list?page=3'),
    );
  });

  it('ignores what is not an http(s) or file address', () => {
    expect(documentKey('')).toBeUndefined();
    expect(documentKey('javascript:void(0)')).toBeUndefined();
    expect(documentKey('mailto:help@a.test')).toBeUndefined();
    expect(documentKey('data:text/html,hi')).toBeUndefined();
  });

  it('handles a long adversarial address quickly', () => {
    const long = `https://a.test/${'/'.repeat(50_000)}index.html${'?a=1'.repeat(1000)}`;
    const started = Date.now();
    expect(documentKey(long)).toMatch(/^https:\/\/a\.test\//);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('isSamePage and haveDifferentHeadings', () => {
  it('needs the same heading, title and content for one page', () => {
    expect(isSamePage(hours, hoursCopy)).toBe(true);
    expect(isSamePage(hours, { ...hoursCopy, contentKey: 'zz' })).toBe(false);
    expect(isSamePage(hours, { ...hoursCopy, title: 'Hours' })).toBe(false);
    expect(isSamePage(view('/a', 'T'), view('/b', 'T'))).toBe(false);
  });

  it('accepts a missing content hash on one side', () => {
    const { contentKey: _k, ...noKey } = hoursCopy;
    expect(isSamePage(hours, noKey)).toBe(true);
  });

  it('tells pages apart only when both have a heading', () => {
    expect(haveDifferentHeadings(ghent, leeds)).toBe(true);
    expect(haveDifferentHeadings(ghent, view('/x', 'X'))).toBe(false);
    expect(haveDifferentHeadings(hours, hoursCopy)).toBe(false);
  });
});

describe('compareDestinations', () => {
  const index = indexViews([ghent, leeds, hours, hoursCopy]);

  it('finds one page at two addresses', () => {
    const r = compareDestinations([`${BASE}/hours`, `${BASE}/opening-hours/`], index);
    expect(r.verdict).toBe('same-page');
    expect(r.pages.map((p) => p.heading)).toEqual(['Opening hours', 'Opening hours']);
  });

  it('finds pages with their own headings', () => {
    const r = compareDestinations([`${BASE}/offices/ghent`, `${BASE}/offices/leeds`], index);
    expect(r.verdict).toBe('different-pages');
    expect(r.pages).toEqual([
      { url: `${BASE}/offices/ghent`, title: 'Ghent office – Northwind', heading: 'Ghent office' },
      { url: `${BASE}/offices/leeds`, title: 'Leeds office – Northwind', heading: 'Leeds office' },
    ]);
  });

  it('is unknown when a destination was not scanned', () => {
    const r = compareDestinations([`${BASE}/offices/ghent`, `https://elsewhere.test/`], index);
    expect(r.verdict).toBe('unknown');
    expect(r.pages).toHaveLength(1);
  });

  it('does not call two parts of one page, or two fragments, the same page', () => {
    expect(compareDestinations([`${BASE}/hours#mon`, `${BASE}/hours#tue`], index).verdict).toBe(
      'unknown',
    );
    expect(
      compareDestinations([`${BASE}/hours#mon`, `${BASE}/opening-hours#mon`], index).verdict,
    ).toBe('unknown');
  });

  it('keeps the first view of a page', () => {
    const idx = indexViews([ghent, { ...ghent, viewport: 'mobile', heading: 'Other' }]);
    expect(compareDestinations([ghent.url], idx).pages[0]?.heading).toBe('Ghent office');
  });
});

describe('suggestedLinkTexts', () => {
  it('uses headings, else titles, without repeats or the current name', () => {
    expect(
      suggestedLinkTexts(
        [
          { url: 'a', title: 'A – Site', heading: 'Ghent office' },
          { url: 'b', title: 'Leeds office – Site' },
          { url: 'c', title: 'x', heading: 'ghent  office' },
          { url: 'd', title: 'x', heading: 'Contact us' },
        ],
        'Contact us',
      ),
    ).toEqual(['Ghent office', 'Leeds office – Site']);
  });
});

describe('linkDestinationPass', () => {
  it('settles a same-name question when every destination is one page', () => {
    const f = sameName(['/hours', '/opening-hours']);
    const r = linkDestinationPass([f, other()], [hours, hoursCopy]);
    expect(r.findings.map((x) => x.ruleId)).toEqual(['static/image-alt']);
    expect(r.resolved).toHaveLength(1);
    expect(r.resolved[0]?.finding).toBe(f);
    expect(r.resolved[0]?.resolvedBy).toMatchObject({
      ruleId: 'at/link-same-name-different-destination',
      engine: 'runner',
      selector: '#contact-1',
      page: f.page,
      evidence: { data: { mechanism: 'same-destination-page' } },
    });
  });

  it('names the headings when the destinations are different pages, and stays a question', () => {
    const [f] = linkDestinationPass(
      [sameName(['/offices/ghent', '/offices/leeds'])],
      [ghent, leeds],
    ).findings;
    expect(f?.tier).toBe('needs-review');
    expect(f?.engine).toBe('engine-at');
    expect(f?.confidence).toBe(DIFFERENT_PAGES_CONFIDENCE);
    expect(f?.message).toContain('/offices/ghent ("Ghent office")');
    expect(f?.question).toBe(
      'The 2 links named "Contact us" have the same context and open pages headed "Ghent office" and "Leeds office". Do those pages serve the same purpose?',
    );
    expect(f?.question?.endsWith('?')).toBe(true);
    expect(f?.fix).toContain('"Ghent office" and "Leeds office"');
    expect(f?.evidence.data?.['destinationPages']).toHaveLength(2);
    expect(f?.evidence.data?.['linkText']).toBe('Contact us');
  });

  it('adds what it knows when only some destinations were scanned', () => {
    const f = sameName(['/offices/ghent', '/offices/paris']);
    const [out] = linkDestinationPass([f], [ghent]).findings;
    expect(out?.question).toBe(f.question);
    expect(out?.message).toBe(f.message);
    expect(out?.evidence.data?.['destinationPages']).toEqual([
      { url: `${BASE}/offices/ghent`, title: 'Ghent office – Northwind', heading: 'Ghent office' },
    ]);
    expect(out?.fix).toContain('A page these links open is headed "Ghent office"');
  });

  it('never drops or raises a likely generic-text finding, but gives it the destinations', () => {
    const f = generic(['/hours', '/opening-hours']);
    const r = linkDestinationPass([f], [hours, hoursCopy]);
    expect(r.resolved).toEqual([]);
    expect(r.findings[0]?.tier).toBe('likely');
    expect(r.findings[0]?.evidence.data?.['destinationPages']).toHaveLength(2);
    expect(r.findings[0]?.fix).toContain('"Opening hours"');
  });

  it('suggests link text for a link with no purpose from the page it opens', () => {
    const [out] = linkDestinationPass([unclear(`${BASE}/offices/ghent#map`)], [ghent]).findings;
    expect(out?.evidence.data?.['destinationPages']).toEqual([
      {
        url: `${BASE}/offices/ghent#map`,
        title: 'Ghent office – Northwind',
        heading: 'Ghent office',
      },
    ]);
    expect(out?.fix).toBe(
      'Give the link text that says where it goes. The page this link opens is headed "Ghent office": link text built from that would say where it goes.',
    );
  });

  it('leaves findings alone when their destinations were not scanned', () => {
    const findings = [sameName(['/a', '/b']), generic(['/c', '/d']), unclear(''), other()];
    const r = linkDestinationPass(findings, [ghent]);
    expect(r.findings).toEqual(findings);
    expect(r.resolved).toEqual([]);
  });

  it('does nothing without title views', () => {
    const findings = [sameName(['/hours', '/opening-hours'])];
    expect(linkDestinationPass(findings, [])).toEqual({ findings, resolved: [] });
  });
});
