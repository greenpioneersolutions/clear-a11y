import { crawl, sitemapUrls, type CrawlOptions, type TextSource } from './crawl.js';
import { parseRobots } from './robots.js';
import { parseSitemap } from './sitemap.js';

const urlset = (locs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locs.map((l) => `  <url>\n    <loc> ${l} </loc>\n    <lastmod>2026-12-01</lastmod>\n  </url>`).join('\n')}
</urlset>`;
const index = (locs: string[]) =>
  `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs
    .map((l) => `<sitemap><loc>${l}</loc></sitemap>`)
    .join('')}</sitemapindex>`;

describe('parseSitemap', () => {
  it('reads url and sitemap locations, decoding entities and CDATA', () => {
    expect(parseSitemap(urlset(['https://a.test/?a=1&amp;b=2', 'https://a.test/x']))).toEqual({
      urls: ['https://a.test/?a=1&b=2', 'https://a.test/x'],
      sitemaps: [],
    });
    expect(parseSitemap(index(['https://a.test/s1.xml']))).toEqual({
      urls: [],
      sitemaps: ['https://a.test/s1.xml'],
    });
    expect(
      parseSitemap(
        '<ns:urlset><ns:url><ns:loc><![CDATA[https://a.test/c]]></ns:loc></ns:url></ns:urlset>',
      ).urls,
    ).toEqual(['https://a.test/c']);
    expect(parseSitemap('not xml at all')).toEqual({ urls: [], sitemaps: [] });
  });

  it('ignores comments, empty and self-closing locs, and entries without a closing tag', () => {
    expect(
      parseSitemap(
        '<urlset><!-- <url><loc>https://a.test/commented</loc></url> -->' +
          '<url><loc/></url><url><loc>  </loc></url>' +
          '<url><LOC>https://a.test/upper</LOC></url>' +
          '<url><loc>https://a.test/<![CDATA[x>y]]></loc></url>' +
          '<url><loc>https://a.test/open',
      ).urls,
    ).toEqual(['https://a.test/upper', 'https://a.test/x>y']);
  });

  it('stays linear on hostile input (many unclosed tags)', () => {
    const start = Date.now();
    for (const bad of [
      '<url><loc>'.repeat(200_000),
      '<url'.repeat(200_000),
      '<![CDATA['.repeat(200_000),
      `<url><loc>${'<![CDATA['.repeat(200_000)}</loc></url>`,
    ])
      parseSitemap(bad);
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('sitemap seeding', () => {
  const files: Record<string, string> = {
    'http://a.test/robots.txt':
      'User-agent: *\nDisallow: /private/\nSitemap: http://a.test/index.xml\nSitemap: http://evil.test/s.xml',
    'http://a.test/index.xml': index([
      'http://a.test/pages.xml',
      'http://a.test/blog.xml',
      'http://evil.test/other.xml',
    ]),
    'http://a.test/pages.xml': urlset([
      'http://a.test/',
      'http://a.test/pricing',
      'http://a.test/private/admin',
      'http://evil.test/phish',
    ]),
    'http://a.test/blog.xml': urlset(['http://a.test/blog/hello', 'http://a.test/pricing']),
  };
  const fetched: string[] = [];
  const text: TextSource = async (url) => {
    fetched.push(url);
    return url in files ? { status: 200, text: files[url] as string } : { status: 404, text: '' };
  };
  const links = async (url: string) =>
    url === 'http://a.test/' ? ['/about', '/private/secret', '/blog/hello'] : [];
  const opts = (o: Partial<CrawlOptions> = {}): CrawlOptions => ({
    start: ['http://a.test/'],
    maxPages: 20,
    sameOrigin: true,
    include: [],
    exclude: [],
    ...o,
  });

  beforeEach(() => (fetched.length = 0));

  it('follows robots.txt Sitemap lines and indexes, staying on the target origin', async () => {
    const robots = new Map([
      ['http://a.test', parseRobots(files['http://a.test/robots.txt'] as string)],
    ]);
    expect(await sitemapUrls(['http://a.test'], text, robots)).toEqual([
      'http://a.test/',
      'http://a.test/pricing',
      'http://a.test/private/admin',
      'http://a.test/blog/hello',
    ]);
    expect(fetched.some((u) => u.includes('evil.test'))).toBe(false);
  });

  it('falls back to /sitemap.xml and respects the file and URL caps', async () => {
    const t: TextSource = async (url) =>
      url === 'http://b.test/sitemap.xml'
        ? { status: 200, text: urlset(['http://b.test/1', 'http://b.test/2', 'http://b.test/3']) }
        : undefined;
    expect(await sitemapUrls(['http://b.test'], t)).toHaveLength(3);
    expect(await sitemapUrls(['http://b.test'], t, new Map(), { files: 1, urls: 2 })).toEqual([
      'http://b.test/1',
      'http://b.test/2',
    ]);
  });

  it('seeds the crawl from sitemaps and skips what robots.txt disallows', async () => {
    const urls = await crawl(opts({ sitemap: true, robots: true }), links, text);
    expect(urls).toEqual([
      'http://a.test/',
      'http://a.test/pricing',
      'http://a.test/blog/hello',
      'http://a.test/about',
    ]);
  });

  it('applies include/exclude to sitemap pages too, and ignores robots unless asked', async () => {
    expect(await crawl(opts({ sitemap: true, exclude: ['/blog/*'] }), links, text)).toEqual([
      'http://a.test/',
      'http://a.test/pricing',
      'http://a.test/private/admin',
      'http://a.test/about',
      'http://a.test/private/secret',
    ]);
    expect(await crawl(opts({ sitemap: true, include: ['/pricing'] }), links, text)).toEqual([
      'http://a.test/',
      'http://a.test/pricing',
    ]);
  });

  it('always scans the listed targets, even when robots.txt disallows them', async () => {
    const t: TextSource = async (url) =>
      url.endsWith('/robots.txt') ? { status: 200, text: 'User-agent: *\nDisallow: /' } : undefined;
    expect(
      await crawl(opts({ start: ['http://c.test/staging'], robots: true }), async () => ['/x'], t),
    ).toEqual(['http://c.test/staging']);
  });

  it('works without a text source (links only), as before', async () => {
    expect(await crawl(opts({ sitemap: true, robots: true }), links)).toEqual([
      'http://a.test/',
      'http://a.test/about',
      'http://a.test/private/secret',
      'http://a.test/blog/hello',
    ]);
  });
});
