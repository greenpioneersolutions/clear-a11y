import { resolveConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import type { LinkSource, TextSource } from '@clear-a11y/crawler';
import { discoverPages } from './discover.js';

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://a.test/pricing</loc></url>
  <url><loc>https://evil.test/phish</loc></url>
  <url><loc>https://a.test/admin/users</loc></url>
  <url><loc>javascript:alert(1)</loc></url>
  <url><loc>https://a.test/blog/</loc></url>
</urlset>`;

const site: Record<string, string[]> = {
  'https://a.test/': ['/about', 'https://other.test/', '/blog/'],
  'https://a.test/about': ['/team'],
  'https://a.test/blog/': ['post-1'],
};

function fakes(robots = '') {
  const fetched: string[] = [];
  const text: TextSource = async (url) => {
    fetched.push(url);
    if (url === 'https://a.test/robots.txt') return { status: robots ? 200 : 404, text: robots };
    if (url === 'https://a.test/sitemap.xml') return { status: 200, text: SITEMAP };
    return undefined;
  };
  const links: LinkSource = async (url) => {
    fetched.push(url);
    return site[url] ?? [];
  };
  return { text, links, fetched };
}

const config = (crawl: NonNullable<ClearA11yConfigInput['crawl']> = {}) => resolveConfig({ crawl });

describe('discoverPages', () => {
  it('reads the sitemap and crawls links on the site origin only', async () => {
    const deps = fakes();
    const found = await discoverPages('https://a.test/', config(), deps);
    expect(found).toEqual({
      pages: [
        'https://a.test/',
        'https://a.test/pricing',
        'https://a.test/admin/users',
        'https://a.test/blog/',
        'https://a.test/about',
        'https://a.test/blog/post-1',
        'https://a.test/team',
      ],
      capped: false,
    });
    // Nothing outside the site is fetched.
    expect(deps.fetched.every((u) => u.startsWith('https://a.test/'))).toBe(true);
  });

  it('reads the sitemap and crawls even when crawl.enabled and crawl.sitemap are off', async () => {
    const found = await discoverPages(
      'https://a.test/',
      config({ enabled: false, sitemap: false }),
      fakes(),
    );
    expect(found.pages).toContain('https://a.test/pricing');
    expect(found.pages).toContain('https://a.test/about');
  });

  it('applies crawl.include, crawl.exclude and crawl.maxPages', async () => {
    const excluded = await discoverPages(
      'https://a.test/',
      config({ exclude: ['/admin/*', '/blog/*'] }),
      fakes(),
    );
    expect(excluded.pages).toEqual([
      'https://a.test/',
      'https://a.test/pricing',
      'https://a.test/about',
      'https://a.test/team',
    ]);
    const included = await discoverPages(
      'https://a.test/',
      config({ include: ['/blog/'] }),
      fakes(),
    );
    expect(included.pages).toEqual([
      'https://a.test/',
      'https://a.test/blog/',
      'https://a.test/blog/post-1',
    ]);
    const capped = await discoverPages('https://a.test/', config({ maxPages: 3 }), fakes());
    expect(capped).toEqual({
      pages: ['https://a.test/', 'https://a.test/pricing', 'https://a.test/admin/users'],
      capped: true,
    });
  });

  it('skips pages robots.txt disallows when crawl.robots is on', async () => {
    const robots = 'User-agent: *\nDisallow: /admin/\n';
    const on = await discoverPages('https://a.test/', config({ robots: true }), fakes(robots));
    expect(on.pages).not.toContain('https://a.test/admin/users');
    const off = await discoverPages('https://a.test/', config(), fakes(robots));
    expect(off.pages).toContain('https://a.test/admin/users');
  });

  it('never fetches a sitemap that robots.txt puts on another origin', async () => {
    const deps = fakes('Sitemap: https://evil.test/sitemap.xml\n');
    const found = await discoverPages('https://a.test/', config(), deps);
    expect(deps.fetched).not.toContain('https://evil.test/sitemap.xml');
    // It falls back to the site's own /sitemap.xml.
    expect(found.pages).toContain('https://a.test/pricing');
    expect(found.pages.every((u) => u.startsWith('https://a.test/'))).toBe(true);
  });

  it('rejects a site that is not an http(s) URL', async () => {
    await expect(discoverPages('file:///etc/passwd', config(), fakes())).rejects.toThrow(
      /Not an http\(s\) URL/,
    );
  });
});
