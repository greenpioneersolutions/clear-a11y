# @clear-a11y/atlas

The Atlas store ([RFC 0003](../../docs/rfcs/0003-atlas.md)): every scan from every client in one SQLite database, with page history and the status of each finding (open, fixed or not re-checked). It is private and used by the Clear A11Y server, which mounts its route handlers under `/atlas`.

It needs Node's built-in `node:sqlite` (Node 22.13 or later). Reports stay files; the store keeps what history, the lifecycle and search need.

## Example

```ts
import { findingHitsToCsv, importIndex, openAtlasStore } from '@clear-a11y/atlas';

const store = await openAtlasStore('.clear-a11y/atlas.db');
const { imported, problems } = await importIndex(store, '.clear-a11y/index.jsonl');
const open = store.findingStatuses({ status: 'open', tier: 'violation' });
store.addPages(['https://example.com/', 'https://example.com/pricing'], 'sitemap');
const map = store.siteMap('https://example.com', { now: new Date() });
const neverScanned = map?.pages.filter((page) => page.neverScanned);
const [latest, previous] = store.pageHistory('https://example.com/pricing');
if (latest && previous) {
  const diff = store.compareScans(previous.scanId, latest.scanId, {
    url: 'https://example.com/pricing',
  });
}
const { findings, pages } = store.search('tier:violation wcag:1.4.3 checkout', { now: new Date() });
const csv = findingHitsToCsv(findings.items);
store.saveSearch('Checkout contrast', 'tier:violation wcag:1.4.3 checkout');
store.close();
```

## What it does

- **Ingest** (`store.ingest`): validates `report.json` with the core schema and its [RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md) index entry, and stores it under the SHA-256 of the report text. Repeating an ingest is safe: the same report never makes two scans.
- **URL normalization** (`normalizeUrl`): lowercases the host, drops fragments, default ports and tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid` and similar), treats `/a` and `/a/` as one page, and sorts the rest of the query. Repo paths and `app://` targets are kept as they are, with no site.
- **Finding status** (`replayFindingStatus`): replays every scan of a page at each viewport. A finding missing from a later scan becomes `fixed` only when that scan comes from a lifecycle source (not the extension or the desktop app, ADR 0031), wasn't narrowed to some engines or pages, loaded the finding's page, state and viewport, had no engine error or unfinished work there, and, for `ai/`, `pdf/` and `persona/` findings, finished that family. A retest that lists it as fixed also counts. Otherwise the finding is `not-rechecked`. Deleting a scan rebuilds the statuses of its pages.
- **History and comparisons**: `pageHistory` lists a page's versions, newest first: one per scan and viewport, with counts by tier and how each state was covered. `scanFindings` shows what one scan reported, whole or for one page. `compareScans` compares any two stored scans, whole or for one page, with core's `diffScans` ([ADR 0006](../../docs/adr/0006-run-diff.md)). A finding gone from the later scan is listed as fixed only under the finding-status rules above; otherwise it's `unverified`.
- **Site map** (`store.siteMap`): every page Atlas knows for a site, scanned or not, with the status of each page view (a page at one viewport and state). The statuses follow the same rules as the coverage map ([RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md)): **covered** when a scan that ran every engine finished that page view recently; **partial** when the newest scan couldn't finish it, or only scans narrowed to some engines looked at it; **stale** when it was covered, but only by scans older than the site's maximum age (90 days unless you set another with `setSiteSettings`); **not scanned** when no scan looked at it. Scans from every entry point count, the browser extension included. Report folders imported without an index entry count as partial: nothing proves every engine finished. The map marks **never-scanned** pages (only discovery knows them) and **orphan** pages (seen in a scan, but not found by the site's sitemap or crawl), counts each page's open findings by tier, and nests pages by URL path into folders with totals. Covered means a scan checked the page view, never that it passes WCAG: automated checks cover only part of it.
- **Discovered pages** (`store.addPages`): adds the pages a sitemap, crawl or link discovery found (the CLI or server runs discovery; Atlas never fetches anything). They show up in the site map as never scanned until a scan covers them.
- **Search** (`store.search`, `parseQuery`): free text plus filter tokens. Keys are case-insensitive, values can be quoted (`client:"Swift Heron"`), a repeated key ORs its values, and different keys AND together:
  - `tier:violation` (`violation`, `likely`, `needs-review`);
  - `wcag:1.4.3`;
  - `rule:keyboard/focus-order-backward` for one rule, or `rule:keyboard/` (or `rule:keyboard*`) for every rule with that prefix;
  - `status:open` (`open`, `fixed`, `not-rechecked`, `never-scanned`). With no `status:`, fixed findings are left out. `status:never-scanned` on its own lists pages only;
  - `scanned:>90d` for pages last scanned more than 90 days ago, `scanned:<7d` for pages scanned in the last 7 days. Never-scanned pages only match `status:never-scanned`;
  - `site:example.com` (a host) or `site:https://example.com` (an origin);
  - `client:swift-heron-41` (an actor id or display name): pages a scan from that client looked at, and findings it last saw.

  Anything else is free text: each word or `"quoted phrase"` is a prefix search over the search index (a finding's rule id, WCAG criteria, message, selector, accessible name and role, and its page URL; a page's URL, path and site name), so `focus`, `focus-order`, `1.4.3` and URL path words all match. A token with an invalid value, such as `tier:bogus`, is searched as text and the result says so in `warnings`. Search text is never run as FTS5 syntax: each term is passed as a quoted FTS5 string, so quotes, `*`, `-`, `:` and `NEAR(` are just characters. Queries are capped at 1,000 characters and 50 terms. Results come in two paged lists, findings (by tier, then URL, then rule) and pages (by URL), each with its full count. The FTS5 index is derived: the store keeps it in step on every ingest, deletion and page change, and `rebuildSearchIndex` rebuilds it.

- **Saved searches** (`listSavedSearches`, `saveSearch`, `deleteSavedSearch`): named queries, stored in canonical form (`formatQuery`). Four are built in and can't be changed or deleted: "Has violations" (`tier:violation`), "Never scanned" (`status:never-scanned`), "Stale scan" (`scanned:>90d`) and "Open questions" (`tier:needs-review`).
- **CSV export** (`findingHitsToCsv`, `pageHitsToCsv`): a header row, RFC 4180 quoting and CRLF line ends. Page text is untrusted, so a text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'` and opens in a spreadsheet as text, not as a formula.
- **Route handlers** (`createAtlasRoutes`, `dispatchAtlas`): the `/atlas/*` HTTP routes with no HTTP framework code. Each handler takes plain inputs (path parameters, the query object, the JSON body and the time) and returns a status, a body and any headers. Each route declares its access, `read` or `admin`, so the server can apply its rules (`ATLAS_OPEN_READ` opens only `read` routes). Every input is checked by hand before it reaches the store, bad input gets `400` and an unknown site, page, scan or saved search `404`, and every list is paged (`limit` at most 1000) or capped (the CSV export at 10,000 rows, saved searches at 500). The routes are listed in the [server README](../../apps/server/README.md#atlas).

  ```ts
  const routes = createAtlasRoutes(store, { openRead: false });
  const res = await dispatchAtlas(routes, 'GET', '/atlas/search', {
    query: { q: 'tier:violation' },
    now: new Date(),
  });
  // res: { status: 200, body: { findings, pages, ... } }
  ```

- **Imports**: `importIndex` loads a project's scan index and its reports. `importReportFolder` loads report folders from before the index existed. Those scans open findings but never mark one fixed. Importing the index later upgrades them.

Nothing here produces findings or changes tiers.
