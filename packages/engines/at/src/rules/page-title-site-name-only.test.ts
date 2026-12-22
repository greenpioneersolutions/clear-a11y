import {
  detectSiteNameOnlyTitle,
  isHomePage,
  isHomePath,
  pageTitleSiteNameOnlyRule,
  type PageTitleSiteNameOnlyInput,
} from './page-title-site-name-only.js';

const LOGO = { name: 'Northwind Gardens', href: 'https://shop.example/' };
const input = (o: Partial<PageTitleSiteNameOnlyInput>): PageTitleSiteNameOnlyInput => ({
  title: 'Northwind Gardens',
  url: 'https://shop.example/delivery',
  homeLinks: [LOGO],
  ...o,
});

describe('at/page-title-site-name-only', () => {
  it('has rule metadata', () => {
    expect(pageTitleSiteNameOnlyRule.id).toBe('at/page-title-site-name-only');
    expect(pageTitleSiteNameOnlyRule.wcag).toEqual(['2.4.2']);
    expect(pageTitleSiteNameOnlyRule.tier).toBe('needs-review');
  });

  it('reports an inner page titled with only the site name', () => {
    expect(detectSiteNameOnlyTitle(input({ h1: 'Delivery and returns' }))).toEqual({
      basis: 'site-name',
      heading: 'Delivery and returns',
      siteName: 'Northwind Gardens',
    });
  });

  it('matches the site name by its words, not its punctuation or case', () => {
    expect(
      detectSiteNameOnlyTitle(input({ title: 'NORTHWIND GARDENS.', h1: 'Delivery' }))?.basis,
    ).toBe('site-name');
  });

  it('reports a title that is only the site part of the heading (ACT c4a8a4 failed 3)', () => {
    expect(
      detectSiteNameOnlyTitle({
        title: 'University of Arkham',
        url: 'https://www.w3.org/WAI/content-assets/wcag-act-rules/testcases/c4a8a4/4c72b3b9.html',
        h1: 'Search results for "accessibility" at the University of Arkham',
        homeLinks: [],
      }),
    ).toEqual({
      basis: 'heading-site-part',
      heading: 'Search results for "accessibility" at the University of Arkham',
    });
    expect(
      detectSiteNameOnlyTitle(
        input({ homeLinks: [], h1: 'Fern care guide for beginners – Northwind Gardens' }),
      )?.basis,
    ).toBe('heading-site-part');
  });

  it('passes a title that names the page, with or without the site name', () => {
    expect(
      detectSiteNameOnlyTitle(
        input({ title: 'Delivery and returns – Northwind Gardens', h1: 'Delivery and returns' }),
      ),
    ).toBeUndefined();
    expect(
      detectSiteNameOnlyTitle(input({ title: 'Delivery and returns', h1: 'Delivery and returns' })),
    ).toBeUndefined();
  });

  it('passes a title that is the start of the heading, or drops only one word', () => {
    expect(
      detectSiteNameOnlyTitle(
        input({ title: 'Fern care', homeLinks: [], h1: "Fern care: a beginner's guide" }),
      ),
    ).toBeUndefined();
    expect(
      detectSiteNameOnlyTitle(
        input({ title: 'Northwind Gardens', homeLinks: [], h1: 'Visit Northwind Gardens' }),
      ),
    ).toBeUndefined();
  });

  it('accepts the home page titled with the site name', () => {
    expect(
      detectSiteNameOnlyTitle(
        input({ url: 'https://shop.example/', h1: 'Plants for small spaces' }),
      ),
    ).toBeUndefined();
    // The logo links to this page: it is the home page, wherever it lives.
    expect(
      detectSiteNameOnlyTitle(
        input({
          url: 'https://shop.example/garden/start.html#top',
          homeLinks: [
            { name: 'Northwind Gardens', href: 'https://shop.example/garden/start.html' },
          ],
          h1: 'Plants for small spaces',
        }),
      ),
    ).toBeUndefined();
  });

  it('skips pages with no heading, or whose heading is the site name too', () => {
    expect(detectSiteNameOnlyTitle(input({}))).toBeUndefined();
    expect(detectSiteNameOnlyTitle(input({ h1: 'Welcome' }))).toBeUndefined();
    expect(detectSiteNameOnlyTitle(input({ h1: 'Northwind Gardens' }))).toBeUndefined();
  });

  it('uses the first heading in main when the h1 is the site name', () => {
    expect(
      detectSiteNameOnlyTitle(input({ h1: 'Northwind Gardens', mainHeading: 'Delivery' })),
    ).toMatchObject({ basis: 'site-name', heading: 'Delivery' });
  });

  it('ignores home links named only "Home"', () => {
    expect(
      detectSiteNameOnlyTitle(
        input({
          title: 'Home',
          homeLinks: [{ name: 'Home', href: 'https://shop.example/' }],
          h1: 'Delivery',
        }),
      ),
    ).toBeUndefined();
  });

  it('skips scripts written without spaces', () => {
    expect(
      detectSiteNameOnlyTitle(
        input({
          title: '北风花园',
          homeLinks: [{ name: '北风花园', href: 'https://shop.example/' }],
          h1: '配送和退货',
        }),
      ),
    ).toBeUndefined();
  });
});

describe('isHomePath and isHomePage', () => {
  it('recognises home addresses', () => {
    for (const url of [
      'https://shop.example/',
      'https://shop.example/index.html',
      'https://shop.example/en/',
      'https://shop.example/en-gb/index.php',
      'https://shop.example/home',
    ]) {
      expect(isHomePath(url), url).toBe(true);
    }
    for (const url of [
      'https://shop.example/delivery',
      'https://shop.example/en/delivery',
      'https://shop.example/search?q=ferns',
      'not a url',
    ]) {
      expect(isHomePath(url), url).toBe(false);
    }
  });

  it('treats a page its home link points at as the home page', () => {
    const links = [{ name: 'Northwind', href: 'https://shop.example/garden/' }];
    expect(isHomePage('https://shop.example/garden/', links)).toBe(true);
    expect(isHomePage('https://shop.example/garden/ferns', links)).toBe(false);
  });
});
