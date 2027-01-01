# RFC 0003: Atlas, and a redesigned report

- Status: Accepted (2027-01-01, narrowed to the accessibility core, #123)
- Author(s): Clear A11Y maintainers
- Date: 2026-12-09, narrowed 2027-01-01
- Issues: #75, #123

## Summary

Atlas is one place to see everything Clear A11Y has scanned: every site, every client and every version of a page. Version 1 is the **accessibility core** only:

- one store for scans from every client, tagged with the client that sent it;
- history and comparisons for each page;
- a site map that shows pages never scanned;
- accessibility search, with saved searches;
- the analytics view and a list of clients;
- the redesigned single-scan report, which has already shipped (#96).

It lets a team ask "what's inaccessible, what's left, and what has never been scanned?", and open the report behind every answer.

Atlas runs on one machine with one command, reading the local scan index from [RFC 0002](0002-scan-index-and-coverage.md). It can also run as a container, with Docker or Podman, so a team can share it. Clients that enroll upload their reports to it.

There's no per-person sign-in in this version. All identity goes through one function, so SSO can replace it later.

### What changed from the first draft

The first draft (2026-12-09) also gave every page technology, SEO, network and freshness facts, collected by a new `@clear-a11y/facts` package ([ADR 0032](../adr/0032-page-facts.md)). #123 proposed shipping without them, and this version does:

- **Deferred to a later RFC, once Atlas v1 is in use:** technology and end-of-life detection, SEO facts, network hosts and API paths, and freshness facts (last-modified dates and the content hash). ADR 0032 is deferred with them.
- **Why:**
  - The mission in AGENTS.md is accessibility testing that matches a human audit. A store for accessibility results serves it directly. An SEO and tech-stack inventory is a different product, and the first draft said it changed the mission.
  - End-of-life data needs regular updates from the network, which pulls against principle 5 (build, test and run offline).
  - Network hosts and API paths can reveal internal services, so they need their own privacy review.
  - SEO facts invite SEO scoring requests.
  - The facts package is the part least tied to accessibility and the easiest to postpone without breaking anything else.
  - Nobody has asked for these facts yet. If a user does, the later RFC starts from ADR 0032.
- **Accepted with freshness and framework detection deferred too** (2027-01-01): both wait for the facts RFC.
- **The result:** v1 changes neither `ScanResult` nor the runner, and needs no change to `@clear-a11y/core`. It reads what scans already record.

The mission statement doesn't change. Atlas v1 is a place to keep and search accessibility results.

## Motivation

- **Results are scattered.** Every entry point saves its scans in a different place: report folders, the bridge's folder, the MCP server's folder, the desktop app's SQLite, and the server's SQLite and files. RFC 0002 gives each project one local list, but teams still have no shared view across people and machines.
- **The dashboard shows only counts.** Run analytics (ADR 0004, ADR 0026, ADR 0031) deliberately carries no URLs, selectors or page text. It can say "we fixed 58 findings". It can't show which page, what's left, or let anyone open the report.
- **Nobody can see what was never tested.** The coverage map (RFC 0002) answers that for one project on one machine. A team needs the same answer across everyone's scans.
- **The report didn't scale.** A 200-finding report was one long page, with the same broken component repeated 23 times and no search. The redesigned report (#96) fixed that for one scan. Atlas does the same across scans.

## Detailed design

### Projects

| Project                                                                 | Tags                                                   | Change                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/atlas` (new)                                               | `type:feature`, `scope:atlas`, `publish:private`       | Storage interface and SQLite implementation, migrations, ingest, URL normalization, finding status, search, saved searches, `resolveActor`, and the route handlers. No HTTP framework code. Used only by the server. |
| `@clear-a11y/atlas-client` (new)                                        | `type:feature`, `scope:atlas-client`, `publish:public` | Client identity, enrollment, upload and outbox, plus the upload envelope and API types. Browser-safe parts are split from Node-only parts by export path.                                                            |
| `@clear-a11y/ui`                                                        | `type:util`                                            | Already holds the report app and its tokens (#96). Gains the Atlas screens as a second app, `atlas-app`, built to static files the server serves. AGENTS.md already lists Atlas under `ui`.                          |
| `server`                                                                | `type:app`                                             | Mounts the Atlas routes and serves the `atlas-app` build                                                                                                                                                             |
| `@clear-a11y/bridge`, `@clear-a11y/mcp-tools`, `@clear-a11y/playwright` | `type:feature`                                         | Upload through `atlas-client` when enrolled. The bridge protocol's scan request gains the extension's client id.                                                                                                     |
| `cli`                                                                   | `type:app`                                             | `clear-a11y atlas`, `atlas enroll`, `atlas import`                                                                                                                                                                   |
| `desktop`, `extension`, `action`                                        | `type:app`                                             | Enrollment settings. The extension keeps a client id and sends it to the bridge.                                                                                                                                     |

Changes from the first draft:

- **No `@clear-a11y/facts`, and no runner change** (deferred with ADR 0032).
- **No `apps/atlas`.** The Atlas UI is a second app in `@clear-a11y/ui`, next to the report app, so both share one set of components and tokens and there's one project fewer. The server serves its static build.
- **No core change.** The upload envelope and API types live in `@clear-a11y/atlas-client`, which the server and `@clear-a11y/atlas` can both import. `ScanIndexEntry` is already in core (RFC 0002).

Boundaries hold:

- The CLI doesn't import the server app. `clear-a11y atlas` starts the built server from the user's clone as a child process.
- `@clear-a11y/ui` depends only on Preact, so it stays `type:util`.
- Public projects depend only on public projects at runtime.

### How Atlas builds on RFC 0002 and ADR 0031

- **The envelope is RFC 0002's index entry.** Every upload carries a `ScanIndexEntry` next to `report.json`, plus the client id. The entry already holds:
  - the source;
  - engine and page narrowing (`scanNarrowing`, ADR 0031);
  - the page views every engine finished cleanly;
  - the incomplete page views;
  - the opt-in families that ran.

  Atlas needs nothing else to apply the lifecycle rules, so `ScanResult` gains no coverage field.

- **Local Atlas reads the index.** `clear-a11y atlas` imports the project's `.clear-a11y/index.jsonl` and watches it for new lines. The CLI, `watch`, the MCP server, the bridge (extension scans) and the desktop app already write to that index, so a local Atlas updates as you scan, from every local client, with no enrollment. `atlas import <dir>` also loads report folders from before the index existed.
- **Statuses match the coverage map.** For pages, the site map uses RFC 0002's statuses (covered, partial, stale, not scanned), its `discoverPages` and its `computeCoverage`. Atlas is the "team coverage on the server" listed as later work in RFC 0002. The difference: an enrolled client deliberately uploads full URLs, instead of salted hashes. "Stale" means what it means in RFC 0002: covered only by scans older than the maximum age (default 90 days, set per site).
- **The lifecycle follows ADR 0026 and ADR 0031.** A finding becomes fixed on a page view only when one of these holds:
  - a later scan from a lifecycle source covered that page view in full, was not engine-narrowed, and, for `ai/`, `pdf/` and `persona/` rules, finished that family;
  - a retest listed it as fixed.

  Extension scans never fix findings (ADR 0031). Neither do desktop scans, for now (see Unresolved questions). A later scan that couldn't prove a finding fixed leaves it visible as "not re-checked". Atlas reuses core's lifecycle helpers where they fit, so the dashboard and Atlas can't disagree.

### Data model

```
actor ─< scan ─< snapshot >─ page >─ site
                     │
                     └─< finding_occurrence
page ─< finding_status   (rebuildable cache)
actor ─< run             (the existing analytics table, plus actor_id)
```

| Entity               | Fields                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `actor`              | id, kind (`client`, `person`, `anonymous`), client type, display name, first seen, last seen. People arrive with SSO.                                                    |
| `site`               | origin, display name, sitemap URLs, URL rules, maximum scan age, last sitemap fetch and its error. Web origins only.                                                     |
| `page`               | site, normalized URL, discovered by (`sitemap`, `crawl`, `link`, `scan`), first seen, last scanned                                                                       |
| `scan`               | id (SHA-256 of `report.json`), actor, the index entry, received at, ingest status and error, report path. Reports stay files under `DATA_DIR`, as server scans do today. |
| `snapshot`           | scan, page, state, viewport, covered or incomplete, HTTP status when the report has it                                                                                   |
| `finding_occurrence` | snapshot, finding id, rule id, tier, WCAG criteria, selector, message                                                                                                    |
| `finding_status`     | page, finding id, status (`open`, `fixed`, `not-rechecked`), first seen, last seen, fixed in. Rebuilt for the touched pages on each ingest or deletion.                  |
| `saved_search`       | name, query, created by, built in. Built in: "Has violations", "Never scanned", "Stale scan", "Open questions".                                                          |
| search index         | full text over pages and findings. SQLite FTS5 (confirmed on Node 26.4; Node 22 and 24 to be checked). Derived and rebuildable.                                          |

No `facts` table and no content hash: those come with the later facts RFC. Until then, a version is a scan, and the timeline shows scans, not content changes.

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

- **Routes.** The Atlas routes are mounted under `/atlas/*`, and the UI is served from the `atlas-app` build. Existing routes don't change.
- **Ingest** is a queue job, and the upload returns `202`. Steps, each safe to repeat:
  1. validate with `parseScanResult` and the index entry schema;
  2. store the files;
  3. index snapshots and findings;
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

Atlas uses the report's frame (#96):

- **Top bar:** a site switcher (including "All sites") and ⌘K / Ctrl+K search.
- **Sidebar sections:** Overview, Site map, Pages, Findings, Search, Reports, Analytics, Clients.
- **Panes:** Pages and Findings use three panes on wide screens: sidebar, list, detail.
- **Phones:** everything stacks to one column.

What each section does:

- **Overview: "Do next" first.** A short, ranked to-do list, each item with one action. The ranking:
  1. violations, weighted by how many pages share them and whether they block a task such as checkout, sign-in or a form;
  2. never-scanned pages;
  3. stale scans;
  4. open questions.

  Below it: site cards and a "Just in" feed of recent uploads. Never-scanned pages offer "Copy scan command", never a scan button.

- **Site map.** A tree table by URL path, with folder totals, columns for accessibility and last scanned, and markers for never-scanned and orphan pages. A "Table · Map" toggle shows a treemap (size = pages, colour = health). Both share a "Colour by" setting: accessibility or scan age. The table is the accessible version of the treemap.
- **Page detail.**
  - The page's open findings by tier and criterion, its coverage status (covered, partial, stale, not scanned) and the clients that scanned it.
  - Above them, a version timeline: one dot per scan. Pick one dot to view that version read-only, or two to compare.
- **Search.** ⌘K jumps to pages, findings, rules and commands. ⌘↵ hands the query to the Search section, which has:
  - checkbox filters: site, tier, status, WCAG criterion, rule, last scanned, client;
  - saved searches as chips;
  - paged results;
  - CSV export.

  Tokens such as `tier:violation`, `wcag:1.4.3`, `rule:keyboard/focus-order-backward`, `status:never-scanned`, `scanned:>90d` and `site:` work in both.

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

### The redesigned report (shipped)

`report.html` already uses this frame (#96 and its follow-ups): Summary, Findings (grouped by problem, page or WCAG), Pages, Review, Focus paths, Reading order and Since your last report, with ⌘K search over an index built into the file. It keeps one file, the same CSP, a complete report with JavaScript off, escaping and deterministic output ([docs/reports.md](../reports.md)).

The first draft's per-page facts panel is deferred with ADR 0032. Atlas v1 adds nothing to the report, beyond sharing its components with the Atlas screens.

### Not in this RFC

- Page facts: technology and end-of-life detection, SEO, network hosts and API paths, freshness ([ADR 0032](../adr/0032-page-facts.md), deferred).
- Sign-in, SSO, roles and per-site permissions.
- Postgres.
- Site maps for repo and app targets. Their reports are stored and searchable, but get no map.
- Starting scans from Atlas.

### Deterministic or AI, tiers and evidence

Nothing in this RFC uses AI or produces findings. Atlas stores, merges and displays findings that engines already made, with their tiers and evidence unchanged.

### Public API changes

- **New packages:** `@clear-a11y/atlas-client` (public). `@clear-a11y/atlas` is private.
- **Core:** none.
- **Server:** the `/atlas/*` routes and `ATLAS_OPEN_READ` / `ATLAS_SITE_DISCOVERY`.
- **Config and CLI:** the `atlas` config section; `clear-a11y atlas`, `atlas enroll`, `atlas import`; `--no-atlas`.
- **Bridge protocol:** the client id in the scan request.

The Finding schema and `ScanResult` don't change. Before the upload step, the upload API and client identity get their own ADR.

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

- **`@clear-a11y/atlas-client`:** enrollment, the outbox while offline, back-off and the caps.
- **Server:** API tests for every `/atlas/*` route, including the access rules: loopback, token, `ATLAS_OPEN_READ`, and writes refused without the token.
- **Dogfood:** every Atlas screen is scanned with every engine at desktop and 320 CSS px, with zero findings of any tier allowed. Added to the `report-dogfood` filter in `dogfood.yml`.
- **Keyboard:** Playwright tests for ⌘K / Ctrl+K, panes, paging and the Group switch.
- **Containers:** `tools/containers/smoke.sh` covers Atlas under Docker and Podman.

## Security and privacy

- **Full reports leave the machine only by enrollment.** A client that is not enrolled uploads nothing. Run analytics events don't change and still carry no URLs or page text.
- **Page content is untrusted data.** Atlas escapes every page-derived value in the UI, as the report does, and serves the UI with a strict Content-Security-Policy. Reports opened inside Atlas keep their own CSP, in a sandboxed frame.
- **No anonymous writes.** Beyond loopback, every write and every existing route needs the token. `ATLAS_OPEN_READ` opens reading only, and the banner makes that visible. Viewers can see every URL, selector and screenshot that was uploaded, and the docs say so plainly.
- **Uploads are checked like server results.** Reports are validated with the core schemas. Artifacts are limited to images under 1.5 MB, and paths are never taken from the request.
- **Site discovery fetches only sites already scanned,** within crawl settings and `robots.txt`.
- **Retention and deletion** let a team remove a client's or a site's data.

Deferring network facts also defers their privacy review: v1 stores no hosts or API paths beyond the scanned page URLs themselves.

## Accessibility of anything we ship

Atlas must pass Clear A11Y with zero findings of any tier (AGENTS.md principle 7), enforced by the dogfood tests above:

- the ⌘K palette is an ARIA combobox with a listbox;
- the panes are landmarks with headings;
- paging uses real buttons and announces the new range in a polite live region;
- only ⌘K / Ctrl+K, with no single-character shortcuts (WCAG 2.1.4);
- visible focus, AA contrast in light and dark, reflow at 320 CSS px, 44 px targets, reduced motion respected;
- the treemap has the tree table as its text alternative;
- tiers and statuses are always text, never colour alone.

## Drawbacks

- Still a real addition: two new packages, a second UI app, a new kind of stored data, and screens to maintain.
- A shared Atlas holds uploaded page content from many sites in one place, so it must be run carefully. With no per-person sign-in yet, read access is all or nothing.
- Without a content hash, the timeline can't tell a real page change from a rescan of the same page. That waits for the facts RFC.

## Alternatives

- **Ship the full first draft, facts included.** Rejected for v1, for the reasons in "What changed from the first draft".
- **Keep freshness and framework detection from the facts** (#123's "possibly keep"). Rejected for v1. Freshness needs the content hash and header reading in the runner, so it brings back a core and runner change. Framework detection helps fix guidance, but repo scans already map findings to source. Both are good first candidates for the facts RFC.
- **A separate Atlas app beside the server.** Two processes, two databases, analytics in one place and reports in another. Rejected: it duplicates storage and deployment.
- **A static Atlas**, generated from report folders into a website. Simple, but it can't take uploads or show live analytics. It may come back later as an export.
- **Anonymous uploads on a shared Atlas.** Rejected. Anyone who can reach the server could fill it with junk, and it would weaken the server's existing token rule.
- **Extending RFC 0002's coverage map instead.** That stays local and per project. Atlas needs a shared store, versions and search. The two share code instead.
- **Adding a coverage field to `ScanResult`.** Rejected. The RFC 0002 index entry already carries what the lifecycle rules need.

## Delivery

Each step is its own pull request. RFC 0002 (#66, #67) and ADR 0031 (#65) have landed, and the report redesign (#96) has shipped.

1. Accept this RFC. Defer ADR 0032.
2. `@clear-a11y/atlas`: the store, migrations, ingest of the local index and of report folders, URL normalization, and the lifecycle (`finding_status`).
3. History and comparisons per page: snapshots, the archive, and `diffScans` between any two.
4. The site map with RFC 0002 statuses, site discovery and never-scanned pages.
5. Accessibility search: the FTS index, search tokens, saved searches and CSV export.
6. Server routes, access rules, `clear-a11y atlas`, and the `atlas-app` screens in `@clear-a11y/ui`.
7. The ADR for the upload API and client identity, then `@clear-a11y/atlas-client` and enrollment in each client. The bridge, MCP tools and Playwright reporter changes are outside the Atlas packages and land with their owners.
8. Container and docs.

Steps 2 to 6 give a working local Atlas with no enrollment, because every local client already writes to the index. Step 7 adds team sharing.

## Unresolved questions

- **Desktop scans and the lifecycle.** Should desktop app scans uploaded to Atlas fix findings? They run the full scanner, but ADR 0026 treats `desktop` events as describing earlier scans. This needs a decision in the client identity ADR.
- **FTS5 on older Node.** Is FTS5 in Node 22's and 24's built-in SQLite? If not, those versions fall back to indexed queries.
- **Agents and Atlas.** Should the MCP server get Atlas read tools, such as "next pages to scan", for agents?
- **Repo and app targets.** How should they appear in Atlas beyond their reports?
