# @clear-a11y/crawler

URL discovery for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Breadth-first from the targets you list, limited to their origins by default, with include/exclude patterns and a page limit. It never crawls beyond what you asked for.

## Install

```sh
npm install @clear-a11y/crawler
npx playwright install chromium   # the browser it drives
```

## Usage

```ts
import { crawl, browserLinkSource } from '@clear-a11y/crawler';

const urls = await crawl(
  {
    start: ['http://localhost:3000/'],
    maxPages: 20,
    sameOrigin: true,
    include: [],
    exclude: ['/admin/*'],
  },
  browserLinkSource(session),
);
```

### Sitemaps and robots.txt

Pass a text source as the third argument to start from sitemaps and to honour robots.txt:

```ts
import { crawl, browserLinkSource, browserTextSource } from '@clear-a11y/crawler';

const urls = await crawl(
  {
    start: ['https://staging.example.com/'],
    maxPages: 50,
    sameOrigin: true,
    include: [],
    exclude: ['/admin/*'],
    sitemap: true,
    robots: true,
  },
  browserLinkSource(session),
  browserTextSource(session),
);
```

- `sitemap: true` reads the `Sitemap:` lines of each origin's robots.txt (or `/sitemap.xml` when there are none), follows sitemap indexes, and queues the pages after the start targets. Only sitemaps and pages on the start origins are used; at most 10 sitemap files and 5,000 URLs. Gzipped sitemaps, and sitemaps not served as XML or text, are skipped.
- `robots: true` skips discovered pages that robots.txt disallows for the `clear-a11y` agent (RFC 9309: the most specific group, longest matching rule, `Allow` wins a tie, `*` and `$` patterns). The start targets are always kept: you asked for them.
- `browserTextSource` fetches through the browser, so the same network rules apply as to scanned pages. `parseRobots`, `robotsAllows`, `parseSitemap` and `sitemapUrls` are exported for other callers.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (CLI guide, configuration reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/crawler
