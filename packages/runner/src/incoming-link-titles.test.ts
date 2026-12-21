import { createFinding, type Finding } from '@clear-a11y/core';
import {
  contentWords,
  describingWords,
  incomingLinkTexts,
  incomingLinkTitlePass,
  incomingLinkTitleRules,
  pageTitleUnlikeLinksRule,
  sameWord,
  sharesWord,
  suggestedTitle,
  titleUnlikeLinks,
  unlikeLinksFinding,
  withIncomingLinks,
  type IncomingLink,
  type PageLinksView,
} from './incoming-link-titles.js';
import { siteTitlePass, type PageTitleView } from './page-titles.js';

const u = (path: string) => `https://shop.test${path}`;

const view = (path: string, title: string, heading?: string): PageTitleView => ({
  url: u(path),
  viewport: 'desktop',
  title,
  ...(heading ? { heading } : {}),
});

const links = (path: string, ...pairs: [string, string][]): PageLinksView => ({
  url: u(path),
  links: pairs.map(([href, text]) => ({ href: u(href), text })),
});

const incoming = (text: string, ...from: string[]): IncomingLink => ({
  text,
  from: from.map(u),
  pageCount: from.length,
});

/** A small site: a home page and a returns page, both with the same navigation. */
const nav: [string, string][] = [
  ['/', 'Northwind Gardens'],
  ['/delivery', 'Delivery'],
  ['/returns', 'Returns and refunds'],
];
const site = [links('/', ...nav), links('/delivery', ...nav), links('/returns', ...nav)];

const siteNameOnly = (path: string, title: string): Finding =>
  createFinding({
    ruleId: 'at/page-title-site-name-only',
    wcag: ['2.4.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'engine-at',
    page: { url: u(path), state: 'default', viewport: 'desktop' },
    target: { selector: 'title' },
    message: `The page title "${title}" is only the site name.`,
    question: `Does the title "${title}" say what this page is?`,
    fix: 'Put what the page is before the site name.',
    evidence: { html: `<title>${title}</title>`, data: { basis: 'site-name', title } },
  });

const imageAlt = (path: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: u(path) },
    target: { selector: 'img' },
    message: 'Image has no alt.',
  });

describe('incomingLinkTexts', () => {
  it('groups the texts of links on other scanned pages by the page they point at', () => {
    const map = incomingLinkTexts(site);
    expect(map.get(u('/returns'))).toEqual([incoming('Returns and refunds', '/', '/delivery')]);
    expect(map.get(u('/'))?.map((l) => l.text)).toEqual(['Northwind Gardens']);
  });

  it('leaves out links from a page to itself, to pages the scan did not visit, and empty texts', () => {
    const map = incomingLinkTexts([
      links('/a', ['/a', 'Self'], ['/elsewhere', 'Not scanned'], ['/b', '   ']),
      links('/b', ['/b#top', 'Back to top']),
    ]);
    expect(map.size).toBe(0);
  });

  it('compares addresses like the title pass: query, fragment, trailing slash and index file ignored', () => {
    const map = incomingLinkTexts([
      links('/help/', ['/help/returns/index.html?x=1#a', 'Returns']),
      links('/help/returns', ['/help', 'Help centre']),
    ]);
    expect(map.get(u('/help/returns'))?.map((l) => l.text)).toEqual(['Returns']);
    expect(map.get(u('/help'))?.map((l) => l.text)).toEqual(['Help centre']);
  });

  it('counts a text once per linking page, ignores case and spaces, and orders by pages', () => {
    const map = incomingLinkTexts([
      links('/a', ['/t', 'Our story'], ['/t', 'About  us'], ['/t', 'about us']),
      links('/b', ['/t', 'ABOUT US']),
      links('/t'),
    ]);
    expect(map.get(u('/t'))).toEqual([
      incoming('About us', '/a', '/b'),
      incoming('Our story', '/a'),
    ]);
  });

  it('counts pages from `scanned` too, for pages whose links were not read', () => {
    const map = incomingLinkTexts([links('/a', ['/t', 'Returns'])], [u('/a'), u('/t')]);
    expect(map.get(u('/t'))?.[0]?.text).toBe('Returns');
  });
});

describe('words', () => {
  it('keeps topic words, without stop words and one-letter Latin words', () => {
    expect(contentWords('Returns & refunds – Northwind Gardens')).toEqual([
      'returns',
      'refunds',
      'northwind',
      'gardens',
    ]);
    expect(contentWords('About us: a short history')).toEqual(['about', 'short', 'history']);
    expect(contentWords('配送について')).toEqual(['配送について']);
  });

  it('leaves out generic link words when a link text describes a page', () => {
    expect(describingWords('Read more')).toEqual([]);
    expect(describingWords('Home')).toEqual([]);
    expect(describingWords('Read more about delivery')).toEqual(['about', 'delivery']);
  });

  it('matches plurals and word starts of four letters or more', () => {
    expect(sameWord('returns', 'return')).toBe(true);
    expect(sameWord('deliveries', 'delivery')).toBe(true);
    expect(sameWord('deliver', 'delivery')).toBe(true);
    expect(sameWord('art', 'article')).toBe(false);
    expect(sameWord('class', 'classes')).toBe(true);
    expect(sharesWord(['our', 'promise'], ['returns', 'refunds'])).toBe(false);
  });

  it('stays fast on a long adversarial text', () => {
    const long = `${'a-'.repeat(50_000)}!`;
    const started = Date.now();
    expect(contentWords(long).length).toBeLessThan(200);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('titleUnlikeLinks', () => {
  const returnsLinks = [incoming('Returns and refunds', '/', '/delivery')];

  it('returns the links when the title shares no word with them or with the heading', () => {
    expect(
      titleUnlikeLinks({ title: 'Our promise', heading: 'Returns and refunds' }, returnsLinks),
    ).toEqual(returnsLinks);
    expect(titleUnlikeLinks({ title: 'Our promise' }, returnsLinks)).toEqual(returnsLinks);
  });

  it('is undefined when the title shares a word with a link text or with the main heading', () => {
    expect(
      titleUnlikeLinks({ title: 'Returns – Northwind Gardens' }, returnsLinks),
    ).toBeUndefined();
    expect(titleUnlikeLinks({ title: 'Refund policy' }, returnsLinks)).toBeUndefined();
    expect(
      titleUnlikeLinks({ title: 'Our promise', heading: 'Our promise on returns' }, returnsLinks),
    ).toBeUndefined();
  });

  it('is undefined without a describing link text or without title words', () => {
    expect(
      titleUnlikeLinks({ title: 'Our promise' }, [incoming('Read more', '/')]),
    ).toBeUndefined();
    expect(titleUnlikeLinks({ title: 'Our promise' }, [])).toBeUndefined();
    expect(titleUnlikeLinks({ title: ' – ' }, returnsLinks)).toBeUndefined();
  });

  it('only weighs describing links: a matching "Home" link does not count, nor does a generic one', () => {
    const mixed = [incoming('Home', '/a'), incoming('Contact', '/a')];
    expect(titleUnlikeLinks({ title: 'Get in touch' }, mixed)).toEqual([incoming('Contact', '/a')]);
  });
});

describe('suggestedTitle', () => {
  it('takes the describing text used by the most pages', () => {
    expect(
      suggestedTitle([
        incoming('Read more', '/a', '/b', '/c'),
        incoming('Returns and refunds', '/a'),
      ]),
    ).toBe('Returns and refunds');
    expect(suggestedTitle([incoming('Click here', '/a')])).toBeUndefined();
  });
});

describe('withIncomingLinks', () => {
  const map = incomingLinkTexts(site);

  it("adds the page's incoming links to the evidence, the question and the fix; tier and id stay", () => {
    const f = siteNameOnly('/returns', 'Northwind Gardens');
    const out = withIncomingLinks(f, map);
    expect(out.id).toBe(f.id);
    expect(out.tier).toBe(f.tier);
    expect(out.confidence).toBe(f.confidence);
    expect(out.message).toBe(f.message);
    expect(out.question).toBe(
      `Links on other pages of this scan call this page "Returns and refunds". ${f.question}`,
    );
    expect(out.question?.endsWith('?')).toBe(true);
    expect(out.fix).toContain('suggest a title starting with "Returns and refunds"');
    expect(out.evidence.data?.['incomingLinks']).toEqual([
      {
        page: u('/returns'),
        links: [{ text: 'Returns and refunds', from: [u('/'), u('/delivery')], pageCount: 2 }],
      },
    ]);
    expect(out.evidence.data?.['basis']).toBe('site-name');
  });

  it('covers every page a site-level finding lists', () => {
    const f = siteNameOnly('/delivery', 'Northwind Gardens');
    const listed = {
      ...f,
      evidence: {
        ...f.evidence,
        data: { ...f.evidence.data, pages: [u('/delivery'), u('/returns')] },
      },
    };
    const out = withIncomingLinks(listed, map);
    const entries = out.evidence.data?.['incomingLinks'] as { page: string }[];
    expect(entries.map((e) => e.page)).toEqual([u('/delivery'), u('/returns')]);
    expect(out.question).toMatch(
      /^Links on other pages of this scan call \/delivery "Delivery"; \/returns "Returns and refunds"\. /,
    );
    expect(out.fix).toContain('"Delivery" (/delivery), "Returns and refunds" (/returns)');
  });

  it('leaves a finding without incoming links as it was', () => {
    const f = siteNameOnly('/orphan', 'Northwind Gardens');
    expect(withIncomingLinks(f, map)).toBe(f);
  });
});

describe('unlikeLinksFinding', () => {
  it('is a needs-review question of the runner on the title, with the links and a suggestion', () => {
    const f = unlikeLinksFinding(view('/returns', 'Our promise', 'Returns and refunds'), [
      incoming('Returns and refunds', '/', '/delivery'),
    ]);
    expect(f).toMatchObject({
      ruleId: 'at/page-title-unlike-links',
      tier: 'needs-review',
      engine: 'runner',
      wcag: ['2.4.2'],
      target: { selector: 'title' },
      page: { url: u('/returns'), state: 'default', viewport: 'desktop' },
    });
    expect(f.question).toBe(
      'Links on other pages of this scan call this page "Returns and refunds", and its title is "Our promise". Does the title say what this page is?',
    );
    expect(f.evidence.data).toMatchObject({
      title: 'Our promise',
      heading: 'Returns and refunds',
      suggestedTitle: 'Returns and refunds',
    });
    expect(f.fix).toContain('starting with "Returns and refunds"');
  });
});

describe('incomingLinkTitlePass', () => {
  const views = [
    view('/', 'Northwind Gardens – Plants and seeds', 'Plants and seeds'),
    view('/delivery', 'Delivery – Northwind Gardens', 'Delivery'),
    view('/returns', 'Our promise – Northwind Gardens', 'Returns and refunds'),
  ];

  it('asks about a title that shares no word with its heading or the links to it', () => {
    const out = incomingLinkTitlePass([imageAlt('/')], views, site);
    expect(out.map((f) => [f.ruleId, f.page.url])).toEqual([
      ['static/image-alt', u('/')],
      ['at/page-title-unlike-links', u('/returns')],
    ]);
  });

  it('adds nothing when every title matches what links call the page', () => {
    const ok = [
      ...views.slice(0, 2),
      view('/returns', 'Returns and refunds – Northwind Gardens', 'Returns and refunds'),
    ];
    expect(incomingLinkTitlePass([], ok, site)).toEqual([]);
  });

  it('adds evidence to an existing title finding on the page instead of a second question', () => {
    const f = siteNameOnly('/returns', 'Our promise – Northwind Gardens');
    const out = incomingLinkTitlePass([f], views, site);
    expect(out.map((x) => x.ruleId)).toEqual(['at/page-title-site-name-only']);
    expect(out[0]?.evidence.data?.['incomingLinks']).toBeDefined();
  });

  it('never drops a finding or changes its tier, and leaves other findings untouched', () => {
    const findings = [imageAlt('/returns'), siteNameOnly('/delivery', 'Northwind Gardens')];
    const out = incomingLinkTitlePass(findings, views, site);
    expect(out[0]).toBe(findings[0]);
    expect(out.slice(0, 2).map((f) => [f.id, f.tier])).toEqual(findings.map((f) => [f.id, f.tier]));
  });

  it('does nothing without links between scanned pages', () => {
    const findings = [siteNameOnly('/returns', 'Northwind Gardens')];
    expect(incomingLinkTitlePass(findings, views, [])).toEqual(findings);
  });

  it('runs after the site title pass: a duplicate-title question lists each page with its links', () => {
    const dup = [
      view('/delivery', 'Help – Northwind Gardens', 'Delivery'),
      view('/returns', 'Help – Northwind Gardens', 'Returns'),
    ];
    const out = incomingLinkTitlePass(siteTitlePass([], dup), dup, site);
    expect(out.map((f) => f.ruleId)).toEqual(['at/page-title-duplicate']);
    const entries = out[0]?.evidence.data?.['incomingLinks'] as { page: string }[];
    expect(entries.map((e) => e.page)).toEqual([u('/delivery'), u('/returns')]);
    expect(out[0]?.question?.endsWith('?')).toBe(true);
  });
});

describe('incomingLinkTitleRules', () => {
  it('is one 2.4.2 needs-review rule of the runner under at/', () => {
    expect(incomingLinkTitleRules.map((r) => [r.id, r.tier, r.engine, r.wcag])).toEqual([
      ['at/page-title-unlike-links', 'needs-review', 'runner', ['2.4.2']],
    ]);
    expect(pageTitleUnlikeLinksRule.title).toBeTruthy();
  });
});
