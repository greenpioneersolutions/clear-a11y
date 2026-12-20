## 2026-12-04: Sitemap discovery and robots.txt are opt-in crawl options (ADR 0010)

- **Decision:** `crawl.sitemap` and `crawl.robots` default to false. Sitemaps are same-origin only and capped (10 files, 5,000 URLs); robots.txt follows RFC 9309 for the `clear-a11y` agent; listed targets are always scanned. Both are fetched through the browser.
- **Why:** Staging and preview sites often disallow every crawler, and the user listed the site explicitly; "scan what you asked for" stays the default. Same-origin sitemaps keep a sitemap from steering the crawler to other hosts.
- **Alternatives:** Robots on by default (scans of staging sites would silently shrink); fetching with Node `fetch` (bypasses the browser's network rules).
