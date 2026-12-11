# Coverage map

The coverage map answers a question every audit starts with: which pages of the site have we checked, and which are left? You might scan with the CLI, the Chrome extension, a coding agent and your Playwright tests. `clear-a11y coverage` puts all of those scans on one page, for one site.

Everything stays on your machine. The map is built from the local scan index (`.clear-a11y/index.jsonl`), which every entry point adds to when it saves a report. No server or account is needed, and no model is used.

**Covered doesn't mean accessible.** A covered page view is one that someone checked with Clear A11Y recently. It doesn't mean the page passes WCAG. Automated checks find only part of what a human audit finds, and a covered page view can still have findings: they're in that scan's report.

## Check a site in three steps

1. **Scan some pages** with any entry point, from the same project folder, so they write to the same index:

   ```sh
   clear-a11y scan https://example.com/ https://example.com/pricing
   ```

2. **Draw the map:**

   ```sh
   clear-a11y coverage https://example.com/
   ```

   It finds the site's pages from its sitemap and links, within your config's crawl settings. It checks each page view (a page at one viewport, in one state) against the index, then writes `.clear-a11y/coverage/coverage.html` and `coverage.json`.

3. **Open `coverage.html`** and scan what's left: the pages marked _Not scanned_ or _Stale_, and the _Partial_ ones once you've fixed what stopped their last scan.

Run `coverage` again whenever you like. It only reads the index, so it never changes your reports.

## Reading the map

Each page view gets one status:

- **Covered:** a scan with every engine finished it in the last 30 days.
- **Partial:** only scans limited to some engines reached it, or the newest scan that reached it couldn't finish it, for example because the page failed to load or an engine ran out of time.
- **Stale:** it was covered, but longer ago than the age limit (`--max-age`, 30 days by default).
- **Not scanned:** no saved scan lists it.

The page starts with a summary by status, then has a table for each page, sorted by address, with one row per page view. Each row shows:

- the status, as text (never by colour alone);
- when it was last scanned, and the path of that scan's `report.json`;
- which entry points checked it (CLI, `watch`, retest, extension, MCP, Playwright), and the opt-in checks that ran on it (AI, PDF, persona).

If page discovery stopped at `crawl.maxPages`, the page says so, because the site may have more pages than the map shows.

Page views come from your config's viewports (`desktop` by default). Each page has its `default` state, plus every state a scan recorded on it, such as an open menu. A state that no scan has found yet can't be listed. Pages are matched by origin and path, so `?utm=...` and `#section` don't make a different page.

## Using `coverage.json`

`coverage.json` is the canonical output; the HTML page is rendered from it. It holds:

- `site`, the index that was read, `maxAgeDays`, the viewports, and how the pages were found (`discovery.method`: `crawl`, `urls` or `index`; `discovery.capped`);
- a `summary`, counting pages, page views and page views per status;
- `pages`, each with its `views`. Each view has its `url`, `state`, `viewport`, `status`, `sources` and `optIn`, and, once scanned, `lastScannedAt` and the `report` path.

Use it to drive the next round. For example, this scans every page with a page view that isn't covered:

```sh
clear-a11y scan $(jq -r '.pages[] | select(any(.views[]; .status != "covered")) | .url' .clear-a11y/coverage/coverage.json)
```

## When to use other options

- **You already know the pages.** Use `--urls pages.txt` (one URL per line) instead of crawling. With `--no-discover`, the map lists only the pages already in the index. Neither fetches anything.
- **Your audit window is shorter or longer.** Set `--max-age <days>`.
- **The scans are in another index**, for example the desktop app's. Pass `--index <file>`.

Every flag is described in the [CLI guide](/guides/cli/#coverage-map). The [scan history](/guides/cli/#scan-history) section explains what the index records, and how to prune it or turn it off.

## Limits

- Coverage is for URL scans only. Repo and app scans in the index are ignored.
- The map shows what was checked, not what was found. For findings, open the reports it lists, or check fixes against a report with [retest](/guides/retest/).
- The index lists the URLs you scanned and never leaves your machine. Keep `.clear-a11y/` out of version control.

The design is in [RFC 0002](rfcs/0002-scan-index-and-coverage.md).
