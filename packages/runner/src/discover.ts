import { launchBrowser, type BrowserSession } from '@clear-a11y/browser';
import type { ClearA11yConfig } from '@clear-a11y/core';
import {
  browserLinkSource,
  browserTextSource,
  crawl,
  normalizeUrl,
  type LinkSource,
  type TextSource,
} from '@clear-a11y/crawler';

/** What `discoverPages` fetches with. Tests pass fakes so they need no browser or network. */
export interface DiscoverDeps {
  /** Links on a page. Default: a real browser (`browserLinkSource`). */
  links?: LinkSource;
  /** robots.txt and sitemaps. Default: a real browser (`browserTextSource`). */
  text?: TextSource;
  /** A browser session to fetch with. Default: one is launched and closed again. */
  session?: BrowserSession;
}

export interface DiscoveredPages {
  /** Page URLs, starting with the site itself. */
  pages: string[];
  /** True when discovery stopped at `crawl.maxPages`: the site may have more pages. */
  capped: boolean;
}

type DiscoverConfig = Pick<ClearA11yConfig, 'crawl' | 'timeoutMs' | 'auth'>;

/**
 * The pages of `site` for the coverage map (RFC 0002): the site URL, the pages in its sitemaps
 * (the `Sitemap:` lines of robots.txt, else `/sitemap.xml`), then the same-origin link crawl,
 * within `crawl.include`, `crawl.exclude`, `crawl.robots` and `crawl.maxPages`. It always reads
 * the sitemap and follows links, whatever `crawl.enabled` and `crawl.sitemap` say, and never
 * leaves the site's origin: sitemap entries and links on other origins are dropped.
 *
 * Sitemaps and pages are untrusted: URLs are parsed and compared, never run. Sitemap parsing is
 * capped (`SITEMAP_LIMITS`) and linear in the file size.
 */
export async function discoverPages(
  site: string,
  config: DiscoverConfig,
  deps: DiscoverDeps = {},
): Promise<DiscoveredPages> {
  const start = normalizeUrl(site);
  if (!start) throw new Error(`Not an http(s) URL: ${site}`);
  const options = {
    start: [start],
    maxPages: config.crawl.maxPages,
    sameOrigin: true,
    include: config.crawl.include,
    exclude: config.crawl.exclude,
    sitemap: true,
    robots: config.crawl.robots,
  };
  const needsBrowser = !deps.links || !deps.text;
  const session =
    deps.session ??
    (needsBrowser ? await launchBrowser({ storageState: config.auth.storageState }) : undefined);
  try {
    const links = deps.links ?? browserLinkSource(session as BrowserSession, config.timeoutMs);
    const text = deps.text ?? browserTextSource(session as BrowserSession, config.timeoutMs);
    const pages = await crawl(options, links, text);
    return { pages, capped: pages.length >= config.crawl.maxPages };
  } finally {
    if (!deps.session && session) await session.close();
  }
}
