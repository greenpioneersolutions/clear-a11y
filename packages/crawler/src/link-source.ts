import { gotoAndSettle, VIEWPORTS, type BrowserSession } from '@clear-a11y/browser';
import type { LinkSource, TextSource } from './crawl.js';

/** Collects `a[href]` and `area[href]` from each page using a real browser. */
export function browserLinkSource(session: BrowserSession, timeoutMs = 30_000): LinkSource {
  return async (url) => {
    const { page, close } = await session.newPage(VIEWPORTS.desktop);
    try {
      await gotoAndSettle(page, url, timeoutMs);
      return await page.$$eval('a[href], area[href]', (els) =>
        els.map((e) => (e as HTMLAnchorElement).href),
      );
    } finally {
      await close();
    }
  };
}

/**
 * Fetches robots.txt and sitemaps by navigating a real page, so the request goes through the same
 * browser network stack (and request guard) as every scanned page. Bodies over 10 MB are ignored.
 */
export function browserTextSource(session: BrowserSession, timeoutMs = 30_000): TextSource {
  return async (url) => {
    const { page, close } = await session.newPage(VIEWPORTS.desktop);
    try {
      const response = await page.goto(url, { waitUntil: 'commit', timeout: timeoutMs });
      if (!response) return undefined;
      const body = await response.body();
      if (body.length > 10_000_000) return undefined;
      return { status: response.status(), text: body.toString('utf-8') };
    } finally {
      await close();
    }
  };
}
