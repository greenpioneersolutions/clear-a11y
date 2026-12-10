# RFC 0003: Atlas, and a redesigned report

- Status: Draft
- Author(s): Clear A11Y maintainers
- Date: 2026-12-09
- Issue: none yet. One will be opened with the pull request.

## Summary

Atlas is one place to see everything Clear A11Y has scanned: every site, every client and every version. Each page shows six layers: accessibility, technology, SEO, network, freshness and history. Everything is searchable, so a team can ask:

- "which pages haven't changed in two years?"
- "where are we still running end-of-life tech?"
- "what's inaccessible, and what has never been scanned?"

The same work redesigns the single-scan `report.html` with Atlas's look and navigation: a sidebar, list-and-detail panes, paging instead of one endless scroll, and ⌘K search over an index built into the file. It stays one offline file.

Atlas runs on one machine with one command, reading the local scan index from [RFC 0002](0002-scan-index-and-coverage.md). It can also be deployed as a container, with Docker or Podman, so a team can share it. Clients that enroll upload their reports to it.

There's no per-person sign-in in this version. All identity goes through one function, so SSO can replace it later.

## Motivation

- **Results are scattered.** Every entry point saves its scans in a different place: report folders, the bridge's folder, the MCP server's folder, the desktop app's SQLite, and the server's SQLite and files. RFC 0002 gives each project one local list. Teams still have no shared view across people and machines.
- **The dashboard is counts only.** Run analytics (ADR 0004, ADR 0026, ADR 0031) deliberately carries no URLs, selectors or page text. It can say "we fixed 58 findings". It can't show which page, what's left, or let anyone open the report.
- **Accessibility work needs context.** Auditors and developers ask:
  - What is this page built with?
  - Is that stack end-of-life?
  - When did this page last change?
  - Which third parties does it call?
  - Is it even in the sitemap?

  These answers decide priorities and fixes. A "label missing" fix differs between a React component library and a jQuery plugin. Today none of this is recorded. [ADR 0032](../adr/0032-page-facts.md) adds it to the scan result as page facts.

- **The report doesn't scale.** A 200-finding report is one long page. The same broken component shows up 23 times, with no search and no way to jump between pages, rules and criteria.

This RFC changes the project's mission statement. Clear A11Y stays an accessibility tester first, and Atlas adds a web inventory around it. AGENTS.md and the README will say so if this RFC is accepted.

## Detailed design

### Projects

| Project                                                                 | Tags                                                   | Change                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/core`                                                      | `type:util`                                            | `PageFacts` (ADR 0032); the Atlas upload envelope and API types                                                                                                                                                      |
| `@clear-a11y/facts` (new)                                               | `type:engine`, `scope:facts`, `publish:public`         | Collects page facts (ADR 0032)                                                                                                                                                                                       |
| `@clear-a11y/atlas` (new)                                               | `type:feature`, `scope:atlas`, `publish:private`       | Storage interface and SQLite implementation, migrations, ingest, URL normalization, finding status, search, saved searches, `resolveActor`, and the route handlers. No HTTP framework code. Used only by the server. |
| `@clear-a11y/atlas-client` (new)                                        | `type:feature`, `scope:atlas-client`, `publish:public` | Client identity, enrollment, upload, outbox. Browser-safe parts are split from Node-only parts by export path.                                                                                                       |
| `@clear-a11y/ui` (new)                                                  | `type:util`, `scope:ui`, `publish:public`              | Preact components and design tokens shared by the report and Atlas. The report's colour tokens and their contrast tests move here.                                                                                   |
| `@clear-a11y/reporter`                                                  | `type:feature`                                         | The redesigned HTML report on `@clear-a11y/ui`                                                                                                                                                                       |
| `@clear-a11y/runner`                                                    | `type:feature`                                         | Calls `@clear-a11y/facts` (ADR 0032)                                                                                                                                                                                 |
| `@clear-a11y/bridge`, `@clear-a11y/mcp-tools`, `@clear-a11y/playwright` | `type:feature`                                         | Upload through `atlas-client` when enrolled. The bridge protocol's scan request gains the extension's client id.                                                                                                     |
| `server`                                                                | `type:app`                                             | Mounts the Atlas routes and serves the `atlas` build                                                                                                                                                                 |
| `atlas` (new, `apps/atlas`)                                             | `type:app`, `scope:atlas-web`, `publish:private`       | The web UI: Vite and Preact, built to static files                                                                                                                                                                   |
| `cli`                                                                   | `type:app`                                             | `clear-a11y atlas`, `atlas enroll`, `atlas import`                                                                                                                                                                   |
| `desktop`, `extension`, `action`                                        | `type:app`                                             | Enrollment settings. The extension keeps a client id and sends it to the bridge.                                                                                                                                     |

Boundaries hold:

- Engines don't import `facts`; the runner calls it.
- The CLI doesn't import the server app. `clear-a11y atlas` starts the built server from the user's clone as a child process.
- `@clear-a11y/ui` depends only on Preact, so it fits `type:util`.
- Public projects depend only on public projects at runtime.

### How Atlas builds on RFC 0002 and ADR 0031

- **The envelope is RFC 0002's index entry.** Every upload carries a `ScanIndexEntry` (RFC 0002) next to `report.json`, plus the client id. The entry already holds:
  - the source;
  - engine and page narrowing (`scanNarrowing`, ADR 0031);
  - the page views every engine finished cleanly;
  - the incomplete page views;
  - the opt-in families that ran.

  Atlas needs nothing else to apply the lifecycle rules, so `ScanResult` gains no coverage field.

- **Local Atlas reads the index.** `clear-a11y atlas` imports the project's `.clear-a11y/index.jsonl` and watches it for new lines. A local Atlas therefore updates as you scan, with no enrollment. `atlas import <dir>` also loads report folders from before the index existed.
- **Statuses match the coverage map.** For pages, the site map uses RFC 0002's statuses (covered, partial, stale, not scanned), its `discoverPages` and its `computeCoverage`. Atlas is the "team coverage on the server" listed as later work in RFC 0002. The difference: an enrolled client deliberately uploads full URLs, instead of salted hashes.
- **The lifecycle follows ADR 0026 and ADR 0031.** A finding becomes fixed on a page view only when one of these holds:
  - a later scan from a lifecycle source covered that page view in full, was not engine-narrowed, and, for `ai/`, `pdf/` and `persona/` rules, finished that family;
  - a retest listed it as fixed.

  Extension scans never fix findings (ADR 0031). Neither do desktop scans, for now (see Unresolved questions). A later scan that couldn't prove a finding fixed leaves it visible as "not re-checked". Atlas reuses core's lifecycle helpers where they fit, so the dashboard and Atlas can't disagree.

### Data model

```
actor ─< scan ─< snapshot >─ page >─ site
                     │
                     ├─< finding_occurrence
                     └── facts
page ─< finding_status   (rebuildable cache)
actor ─< run             (the existing analytics table, plus actor_id)
```

| Entity               | Fields                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `actor`              | id, kind (`client`, `person`, `anonymous`), client type, display name, first seen, last seen. People arrive with SSO.                                                    |
| `site`               | origin, display name, sitemap URLs, URL rules, last sitemap fetch and its error. Web origins only.                                                                       |
| `page`               | site, normalized URL, discovered by (`sitemap`, `crawl`, `link`, `scan`), first seen, last scanned, latest content hash                                                  |
| `scan`               | id (SHA-256 of `report.json`), actor, the index entry, received at, ingest status and error, report path. Reports stay files under `DATA_DIR`, as server scans do today. |
| `snapshot`           | scan, page, state, viewport, covered or incomplete, content hash, HTTP status                                                                                            |
| `finding_occurrence` | snapshot, finding id, rule id, tier, WCAG criteria, selector, message                                                                                                    |
| `finding_status`     | page, finding id, status (`open`, `fixed`, `not-rechecked`), first seen, last seen, fixed in. Rebuilt for the touched pages on each ingest or deletion.                  |
| `facts`              | the `PageFacts` of each page and viewport in a scan (ADR 0032)                                                                                                           |
| `saved_search`       | name, query, created by, built in. Built in: "Stale 2+ years", "End-of-life tech", "Has violations", "Never scanned".                                                    |
| search index         | full text over pages, findings and facts. SQLite FTS5 (confirmed on Node 26.4; Node 22 and 24 to be checked). Derived and rebuildable.                                   |

**URL normalization** per site:

- lowercase the host;
- drop fragments and default ports;
- treat `/a` and `/a/` as the same page;
- strip tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid` and similar);
- sort the remaining parameters.

Each site can list which parameters make a separate page.

**Versions.**

- A page's current view is the newest snapshot for each state and viewport, with findings from `finding_status`.
- Every older snapshot stays in the archive, and any two can be compared with `diffScans` (ADR 0006).
- A moving content hash marks a version as "content changed".
- Atlas keeps everything by default. An optional retention setting matches the analytics one.

**Storage.** SQLite through Node's built-in `node:sqlite`, with forward-only migrations run at startup. The storage interface takes plain objects, so a Postgres implementation can follow without touching callers.

### Clients: identity, enrollment, upload

**Identity.** On first run, each client makes an id (UUID) and a readable name, such as `swift-heron-41`, which can be renamed in Atlas:

| Client             | Where the identity is stored                          |
| ------------------ | ----------------------------------------------------- |
| CLI and MCP server | `~/.config/clear-a11y/atlas.json` (shared)            |
| Extension          | `chrome.storage.local`                                |
| Desktop app        | Its app data folder                                   |
| GitHub Action      | Name derived from the repo and workflow; no stored id |

**Enrollment.** `clear-a11y atlas enroll <url> [--token-env NAME]`, or the matching settings field, registers the client with `POST /atlas/clients`. It can safely be repeated. If a response ever returns a client token (the SSO seam), the client stores it.

**Uploads.**

| Client                       | Uploads                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| CLI, MCP server, desktop app | Their own scans, after each one                                                     |
| Extension, Local mode        | The bridge uploads, tagged with the extension's client id                           |
| Extension, Solo mode         | Nothing. ADR 0027 and ADR 0031 keep the extension free of network calls of its own. |
| GitHub Action                | An `atlas-url` input, with the token as a repo secret                               |
| Playwright reporter          | A reporter option                                                                   |
| Server schedules             | Saved straight into the store                                                       |

**Upload calls.**

- `POST /atlas/scans` with `{ entry, client }` and `report.json`. The scan id is the report's hash, so a retry never makes a duplicate.
- `PUT /atlas/scans/:id/artifacts/:name` for each screenshot crop: image types only, 1.5 MB each, as the HTML report already enforces.

**Outbox.** If Atlas can't be reached, the upload waits in `~/.clear-a11y/outbox/`. It's retried with back-off on the next run or at startup. Uploads older than 30 days, or past a 500 MB cap, are dropped with a warning. **A scan never fails because Atlas is down.**

Config gains `atlas.upload` (default `true` once enrolled), and `scan` gains `--no-atlas`. Run analytics events don't change.

### Server and access

- **Routes.** The Atlas routes are mounted under `/atlas/*`, and the UI is served from the `atlas` build. Existing routes don't change.
- **Ingest** is a queue job, and the upload returns `202`. Steps, each safe to repeat:
  1. validate with `parseScanResult` and the index entry schema;
  2. store the files;
  3. index snapshots, findings and facts;
  4. rebuild `finding_status` for the touched pages;
  5. update the search index.
- **Site discovery.** When Atlas first sees a site, it fetches that site's `robots.txt` and `sitemap.xml` through `discoverPages` (RFC 0002) and refreshes them daily, so listed but never-scanned pages appear. It only fetches sites someone has already scanned, within the crawl settings. `ATLAS_SITE_DISCOVERY=false` turns it off.
- **Access.**
  - **On loopback** (the default, `127.0.0.1`), nothing is needed.
  - **Beyond loopback,** the server's existing rule stands: `CLEAR_A11Y_TOKEN` is required ([config.ts](../../apps/server/src/config.ts)).
  - **Read-only sharing.** `ATLAS_OPEN_READ=true` lets anyone who can reach the server open the Atlas UI and its read routes without the token. A banner on every screen says so. That's how a team shares Atlas before SSO, with nobody signing in.
  - **Everything else still needs the token:** uploads, enrollment, renames, deletions, and every existing route (scans, schedules, runs, `/mcp`). A server that accepts anonymous writes could be filled with junk, and an anonymous scan route would let anyone start crawls from it. In the UI, an admin action asks for the token once per session.
- **The SSO seam.** Every request goes through `resolveActor(request)`. Today it returns `anonymous` for viewers, the client actor for uploads, and `admin` when the token is presented. Every write records its actor. SSO, invite links or a trusted proxy header later replace only this function.

### Screens

Atlas and the report share one frame:

- **Top bar:** a site switcher (including "All sites") and ⌘K / Ctrl+K search.
- **Sidebar sections:** Overview, Site map, Pages, Findings, Search, Technology, SEO, Network, Reports, Analytics, Clients.
- **Panes:** Pages and Findings use three panes on wide screens: sidebar, list, detail.
- **Phones:** everything stacks to one column.

What each section does:

- **Overview: "Do next" first.** A short, ranked to-do list across all layers, each item with one action. The ranking:
  1. violations, weighted by how many pages share them and whether they block a task such as checkout, sign-in or a form;
  2. end-of-life tech;
  3. never-scanned pages;
  4. open questions.

  Below it: site cards and a "Just in" feed of recent uploads. Never-scanned pages offer "Copy scan command", never a scan button.

- **Site map.** A tree table by URL path, with folder totals, columns for accessibility, last changed and tech, and markers for never-scanned and orphan pages. A "Table · Map" toggle shows a treemap (size = pages, colour = health). Both share a "Colour by" setting: accessibility, freshness, end-of-life tech or SEO. The table is the accessible version of the treemap.
- **Page detail.**
  - Six verdict cards: Accessibility, Technology, SEO, Network, Freshness, History. They work as tabs, with one layer's detail open below.
  - Above them, a version timeline: one dot per snapshot, filled where the content changed. Pick one dot to view that version read-only, or two to compare.
- **Search.** ⌘K jumps to pages, findings, rules and commands. ⌘↵ hands the query to the Search section, which has:
  - checkbox filters: site, accessibility, technology, last changed, client;
  - saved searches as chips;
  - paged results;
  - CSV export.

  Tokens such as `tech:jquery`, `stale:>2y`, `tier:violation` and `site:` work in both.

- **Findings.** A "Group" switch: Problem (default), Page or WCAG, remembered per browser. Grouped by problem, a row is one kind of problem with its count and pages. Fix guidance comes first, naming the shared source location when one is known, then you step through the instances.
- **Reports.** Every uploaded scan, newest first and paged, filterable by site and client. Each one opens the full report or compares with another scan.
- **Analytics.** Today's `analytics.html`, live and scoped by the site switcher:
  - open, new and fixed findings;
  - median time to fix;
  - the weekly trend;
  - top rules;
  - runs by source;
  - outcomes.
- **Clients.** Every named install with type, last seen and uploads, renamable, each with its own drill-down. It becomes "People and clients" with SSO.

### The redesigned report

`report.html` uses the same frame, with these sections: Summary, Findings, Pages, WCAG, Review, Focus paths, Since last report, and a per-page facts panel (ADR 0032).

What stays as it is (`docs/reports.md`):

- **One file and the same CSP.** `default-src 'none'`, inline styles and scripts, `data:` images, no network.
- **Complete with JavaScript off.** The writer renders every finding and question as HTML.
- **Escaping and determinism.** All page-derived text is escaped, and output is deterministic.
- **Tier never by colour alone.** Plus the existing focus path diagrams and the colour-token contrast tests.

What's new:

- **Inline data:** the findings as JSON, plus a search index built when the report is written.
- **A small script** that turns the HTML into panes with paging and ⌘K.

### Not in this RFC

- Sign-in, SSO, roles and per-site permissions.
- Postgres.
- Site maps for repo and app targets. Their reports are stored and searchable, but get no map.
- Starting scans from Atlas.
- SEO scoring or advice. We record SEO facts only.

### Deterministic or AI, tiers and evidence

Nothing in this RFC uses AI or produces findings. Atlas stores, merges and displays findings that engines already made, with their tiers and evidence unchanged. Facts (ADR 0032) are deterministic and have no tier.

### Public API changes

- **New packages:** `@clear-a11y/facts`, `@clear-a11y/atlas-client`, `@clear-a11y/ui`.
- **Core:** `PageFacts` and the upload envelope.
- **Server:** the `/atlas/*` routes and `ATLAS_OPEN_READ` / `ATLAS_SITE_DISCOVERY`.
- **Config and CLI:** the `atlas` and `facts` config sections; `clear-a11y atlas`, `atlas enroll`, `atlas import`; `--no-atlas` and `--no-facts`.
- **Bridge protocol:** the client id in the scan request.

The Finding schema does not change. Before implementation, the upload API and client identity get their own ADR.

## Measurement

No detection changes, so `bench:run` must show no change in recall or precision. Each implementation pull request records that.

Tests:

- **`@clear-a11y/atlas`:**
  - table tests for URL normalization;
  - the lifecycle merge: engine-narrowed scans, incomplete page views, extension scans, opt-in families, retests, reports from before the index existed, reopened findings;
  - ingest can be repeated;
  - deletion rebuilds statuses;
  - search and saved searches.

  Uses in-memory SQLite.

- **`@clear-a11y/facts`:** per-signature tests and the extractors (ADR 0032). New `fixtures/facts/` pages are served locally.
- **`@clear-a11y/atlas-client`:** enrollment, the outbox while offline, back-off and the caps.
- **Server:** API tests for every `/atlas/*` route, including the access rules: loopback, token, `ATLAS_OPEN_READ`, and writes refused without the token.
- **Dogfood:** every Atlas screen and the new report (plain, retest and empty) are scanned with every engine at desktop and 320 CSS px, with zero findings of any tier allowed. Added to the `report-dogfood` filter in `dogfood.yml`.
- **Keyboard:** Playwright tests for ⌘K / Ctrl+K, panes, paging and the Group switch.
- **Containers:** `tools/containers/smoke.sh` covers Atlas under Docker and Podman.

## Security and privacy

- **Full reports leave the machine only by enrollment.** A client that is not enrolled uploads nothing. Run analytics events don't change and still carry no URLs or page text.
- **Page content is untrusted data.** Atlas escapes every page-derived value in the UI, as the report does, and serves the UI with a strict Content-Security-Policy. Reports opened inside Atlas keep their own CSP, in a sandboxed frame.
- **No anonymous writes.** Beyond loopback, every write and every existing route needs the token. `ATLAS_OPEN_READ` opens reading only, and the banner makes that visible. Viewers can see every URL, selector and screenshot that was uploaded, and the docs say so plainly.
- **Uploads are checked like server results.** Reports are validated with the core schemas. Artifacts are limited to images under 1.5 MB, and paths are never taken from the request.
- **Site discovery fetches only sites already scanned,** within crawl settings and `robots.txt`.
- **Network facts drop query strings and id-like path segments** (ADR 0032).
- **Retention and deletion** let a team remove a client's or a site's data.

## Accessibility of anything we ship

Atlas and the new report must pass Clear A11Y with zero findings of any tier (AGENTS.md principle 7), enforced by the dogfood tests above:

- the ⌘K palette is an ARIA combobox with a listbox;
- the panes are landmarks with headings;
- paging uses real buttons and announces the new range in a polite live region;
- only ⌘K / Ctrl+K, with no single-character shortcuts (WCAG 2.1.4);
- visible focus, AA contrast in light and dark, reflow at 320 CSS px, 44 px targets, reduced motion respected;
- the treemap has the tree table as its text alternative;
- tiers and statuses are always text, never colour alone.

## Drawbacks

- A large addition: four new projects and an app, a new kind of stored data, and UI to maintain.
- Atlas widens the mission beyond accessibility. Tech, SEO and freshness data need upkeep: signatures and end-of-life data (ADR 0032).
- A shared Atlas holds sensitive page content from many sites in one place, so it must be run carefully. With no per-person sign-in yet, read access is all or nothing.
- The redesigned report carries a search index and a script, so files grow.

## Alternatives

- **A separate Atlas app beside the server.** Two processes, two databases, analytics in one place and reports in another. Rejected: it duplicates storage and deployment.
- **A static Atlas**, generated from report folders into a website. Simple, but it can't take uploads or show live analytics. It may come back later as an export.
- **Anonymous uploads on a shared Atlas.** Rejected. Anyone who can reach the server could fill it with junk, and it would weaken the server's existing token rule.
- **Extending RFC 0002's coverage map instead.** That stays local and per project. Atlas needs a shared store, versions, facts and search. The two share code instead.
- **Adding a coverage field to `ScanResult`.** Rejected. The RFC 0002 index entry already carries what the lifecycle rules need.

## Delivery

Each step is its own issue and pull request, after RFC 0002's work (#66, #67) and ADR 0031 (#65), because those change `packages/core` too.

1. Accept this RFC and ADR 0032. Write the ADR for the upload API and client identity.
2. `@clear-a11y/ui` and the report redesign. Useful on its own.
3. `@clear-a11y/facts` and the runner changes (ADR 0032).
4. `@clear-a11y/atlas`: store, migrations, ingest, lifecycle, search.
5. Server routes, access rules and the `atlas` UI.
6. `@clear-a11y/atlas-client` and enrollment in each client.
7. Container, docs, `clear-a11y atlas`, and the AGENTS.md and README mission update.

## Unresolved questions

- **Desktop scans and the lifecycle.** Should desktop app scans uploaded to Atlas fix findings? They run the full scanner, but ADR 0026 treats `desktop` events as describing earlier scans. This needs a decision in the client identity ADR.
- **FTS5 on older Node.** Is FTS5 in Node 22's and 24's built-in SQLite? If not, those versions fall back to indexed queries.
- **Data licences.** The endoflife.date data licence and the public suffix list source (ADR 0032).
- **Agents and Atlas.** Should the MCP server get Atlas read tools, such as "next pages to scan" or "pages on end-of-life tech", for agents?
- **Repo and app targets.** How should they appear in Atlas beyond their reports?
