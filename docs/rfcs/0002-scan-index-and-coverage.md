# RFC 0002: Local scan index and coverage map

- Status: Accepted
- Author(s): Clear A11Y maintainers
- Date: 2026-12-09
- Issue: #66 (scan index), #67 (coverage map)

## Summary

Every Clear A11Y entry point saves its scans, but each saves to its own place: report folders under `.clear-a11y/`, the bridge's `.clear-a11y/extension/`, the MCP server's `.clear-a11y/mcp/`, the desktop app's SQLite history. Nothing lists everything that was scanned, and nothing says which pages, states and viewports of a site have been checked and which are left.

This RFC adds:

- a **local scan index**, `.clear-a11y/index.jsonl`, with one line per saved scan, written by every entry point;
- **`clear-a11y history`**, which lists and prunes the index;
- **`clear-a11y coverage <site>`**, which compares the index against the site's pages and writes `coverage.json` and `coverage.html`, showing each page view as covered, partial, stale or not scanned.

Everything stays on the user's machine. Run analytics events don't change.

## Motivation

- **Audit planning.** An accessibility audit starts with a page sample. A team that scans with the CLI, the extension and an agent can't answer "which pages have we looked at this month?" without opening report folders one by one.
- **Honest coverage.** AGENTS.md asks us to measure, not claim. ADR 0026 already works out, per run, which page views were scanned cleanly (`coveredPageKeys`). That knowledge is thrown away after the event is built. Keeping it locally lets a user see what is left, including page views where an engine failed or ran out of time.
- **One list across entry points.** Once ADR 0031 lands, analytics can count extension and MCP runs, but only for teams that run a server. The index gives every user the same list with no server.

## Detailed design

### The index entry

The schema lives in `@clear-a11y/core` (`ScanIndexEntrySchema`, strict, version 1). It holds only pure types, so core keeps no I/O:

```ts
interface PageViewKey {
  url: string;
  state: string;
  viewport: string;
}

interface ScanIndexEntry {
  v: 1;
  scanId: string; // the id the entry point already uses (MCP `s-…`, the bridge's folder name), else a new one
  finishedAt: string; // ISO 8601
  source: RunEventSource; // the same values as run events, including `extension` and `mcp` (ADR 0031)
  target: 'url' | 'repo' | 'app';
  report: string; // report.json, relative to the index's folder
  narrowed?: 'engines' | 'pages'; // the same narrowing rules as run events (scanNarrowing, ADR 0031)
  pages: PageViewKey[]; // page views every engine finished cleanly (the coveredPageKeys rule)
  incomplete?: PageViewKey[]; // the other page views: load errors, engine errors, analyticsGaps entries
  pagesTruncated?: true; // more than 5000 page views: read the report for the rest
  optIn: OptInFamily[]; // opt-in families the scan finished (optInFromConfig minus incompleteFamilies)
  counts: { violation: number; likely: number; needsReview: number };
}
```

An entry holds URLs, states and a report path: the same data `report.json` already holds, in the same local folder.

### Where the index lives

There is one index per project: `<project>/.clear-a11y/index.jsonl`. The project is the folder the entry point started in:

- the working directory for the CLI and `clear-a11y connect`;
- the `cwd` option for the MCP server;
- the test project's root for the Playwright reporter.

`.clear-a11y/` is already where reports are saved by default. The getting-started docs will gain a line asking users to add it to `.gitignore`, because the index lists URLs.

Config gains `index.enabled` (default `true`) and `index.path` (default `.clear-a11y/index.jsonl`).

- **The GitHub Action** writes no index by default, because CI workspaces are thrown away after the job.
- **The desktop app** keeps its SQLite history and also writes the same entry format to `<userData>/.clear-a11y/index.jsonl`. `clear-a11y history --index <file>` and `clear-a11y coverage --index <file>` read it. See the unresolved questions for pointing the desktop app at a project.

### Writing

Building the entry and writing it are split between two packages, because `@clear-a11y/reporter` depends only on `@clear-a11y/core` and the covered-page-view rule lives in `@clear-a11y/runner`:

- `@clear-a11y/runner` gains `buildIndexEntry(result, { source, target, narrowed, optIn, scanId })`. It returns the entry without `report` (`ScanIndexEntryDraft` in core). `pages` and `incomplete` come from `pageViewCoverage(result)`, the structured form of the `coveredPageKeys` rule, so run events and the index can't disagree about which page views were covered. Each view keeps its URL as scanned. Covered views are kept first when the 5000 cap cuts the list.
- `@clear-a11y/reporter` gains `appendIndexEntry(indexPath, entry)` and `readIndex(indexPath)`.
- `writeReports` takes an optional `index` option (`{ path, entry, onWarning }`). When it is set, `writeReports` writes the reports, sets the entry's `report` to the path of `report.json` relative to the index's folder, and appends it. It needs the `json` format; without it, the entry is skipped with a warning. A lock timeout or write error is passed to `onWarning` and never fails the report write.
- The CLI (`scan`, `retest`, `watch`), the bridge, the MCP tools and the Playwright reporter call `buildIndexEntry` and pass the result to `writeReports`.
- The desktop app calls `buildIndexEntry` and `appendIndexEntry` directly.

Several processes can write at once: a `watch` session, the bridge and an agent's MCP server in the same project. Each append is one `appendFile` call made while holding an exclusive lock file, `index.jsonl.lock`, created with `wx`. A lock older than 30 seconds is treated as stale. `readIndex` skips a line that doesn't parse (a crash mid-write) and reports how many it skipped.

### `clear-a11y history`

- **Listing.** `clear-a11y history` lists entries newest first: when, source, target, the first URL or the repo, finding counts by tier, and the report path.
  - Filters: `--source`, `--target`, `--url <prefix>`, `--since <date>`.
  - `--json` prints the entries.
- **Pruning.** `clear-a11y history prune` removes entries whose report folder no longer exists. `--before <date>` also removes older entries. Pruning rewrites the file under the same lock.

### `clear-a11y coverage <site>`

Coverage covers URL targets only in this RFC. Repo and app coverage are listed under unresolved questions.

1. **The pages.** By default, `discoverPages(site, config)` in `@clear-a11y/runner` finds them through `@clear-a11y/crawler`: `sitemap.xml` and the link crawl, within `crawl.include`, `crawl.exclude`, `crawl.robots` and `crawl.maxPages`. `--urls <file>` uses an explicit list instead. `--no-discover` uses only the URLs already in the index.
2. **The page views.** Each page × each configured viewport × the states known for it. `default` is always known. Any state an index entry has recorded on that page is added. States that no scan has found yet can't be listed.
3. **The status.** `computeCoverage(pages, entries, { now, maxAgeDays })` in `@clear-a11y/runner` is a pure function. It gives each page view one status, from the newest entries that touch it:
   - **covered:** a scan narrowed at most to pages listed it in `pages` within `--max-age` days (default 30);
   - **partial:** only engine-narrowed scans listed it (Playwright, `--engines`), or the newest scan listed it in `incomplete`;
   - **stale:** covered, but only by scans older than `--max-age`;
   - **not scanned:** no entry lists it.

   Each page view also records the sources that covered it and the opt-in families that ran (`ai`, `pdf`, `persona`). Extension scans count as covered here. The coverage map answers "has someone checked this page view", not "is this finding fixed", and the source column shows where each check came from. ADR 0031's lifecycle rule is unaffected.

4. **Output.** `coverage.json` is the canonical output. `coverage.html` is rendered from it by `@clear-a11y/reporter` (`toCoverageHtml`). The page shows a summary by status, then one row per page with its views. Status is shown as text, never by colour alone. `--out` sets the folder and `--format json,html` the formats.

### Projects, tags and boundaries

No new projects.

| Project                                                                 | Tags           | Change                                                                                                      |
| ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/core`                                                      | `type:util`    | `ScanIndexEntrySchema`, `PageViewKey`, `ScanIndexEntryDraft`, the `index` config, the coverage result types |
| `@clear-a11y/reporter`                                                  | `type:feature` | `appendIndexEntry`, `readIndex`, the `index` option on `writeReports`, `toCoverageHtml`                     |
| `@clear-a11y/runner`                                                    | `type:feature` | `buildIndexEntry`, `pageViewCoverage`, `discoverPages`, `computeCoverage`                                   |
| `@clear-a11y/bridge`, `@clear-a11y/mcp-tools`, `@clear-a11y/playwright` | `type:feature` | pass the `index` option                                                                                     |
| `cli`                                                                   | `type:app`     | `history` and `coverage` commands; the `index` option on `scan`, `retest` and `watch`                       |
| `desktop`                                                               | `type:app`     | append an entry when a scan finishes                                                                        |

Apps only parse flags and call `reporter` and `runner`. The reporter never depends on the runner. No engine changes, and no finding tiers change.

## Measurement

This RFC changes no detection, so the benchmark is unaffected. The tests:

- **Unit tests:**
  - the entry schema;
  - lock acquisition, stale locks and concurrent appends (two writers, many entries, no lost or torn lines);
  - `readIndex` with a torn last line;
  - every `computeCoverage` status, including engine-narrowed entries, `incomplete` page views and age cut-offs.
- **Integration tests:**
  - two CLI scans of the fixture site, then `history --json`, which lists both;
  - `coverage` against `fixtures:serve`. If the fixture site has no `sitemap.xml`, the test adds one, and the test checks covered and not-scanned pages.

## Security and privacy

- The index never leaves the machine and holds nothing a saved report doesn't. Like reports, it should stay out of version control (see "Where the index lives"). Run analytics events don't change.
- Discovery fetches only the site the user names, within its crawl settings and `robots.txt`, as AGENTS.md requires. Sitemap entries on other origins are dropped.
- Sitemap and page content are untrusted data. URLs are parsed and compared, never run, and no AI is involved.

## Accessibility of anything we ship

`coverage.html` joins the dogfood scan, as `analytics.html` did (ADR 0026), and must have zero `violation` findings. Its status table uses real table markup with row and column headers, and any filters added later must be native form controls (the first version has none, so it needs no script).

## Drawbacks

- One more file to keep consistent with reports that users move or delete. `history prune` and relative report paths limit the damage.
- One index per project means the desktop app's scans sit in a separate index until it can be pointed at a project.
- Lock files can behave badly on some network drives. The stale-lock timeout keeps a dead lock from blocking scans. The fallback is a warning and a skipped index entry, never a failed scan.

## Alternatives

- **A SQLite index.** It handles concurrent writers well, but it adds a native dependency to every entry point and a binary file users can't read or grep. JSONL with a lock is enough for one line per scan.
- **One index per user (`~/.clear-a11y/`).** This gives one list across every project, but it mixes unrelated projects and their URLs in one file, and it doesn't follow the `.clear-a11y/` convention reports already use.
- **Build the index on demand by walking report folders.** No new file, but it is slow on large histories, it can't see scans saved outside `.clear-a11y/`, and a report doesn't say which entry point made it.
- **Coverage on the server only.** This would need a server and the analytics salt for every user. It conflicts with "open and self-hostable, works offline". It stays a later option (below).

## Later work (not in this RFC)

**Team coverage on the server.** Run events already carry salted page hashes (ADR 0026). `clear-a11y coverage --remote` could hash the discovered pages with the same salt and compare them with the server's stored hashes. The team dashboard would then show coverage without any URL leaving a machine. This needs its own ADR, because it adds a server endpoint.

## Delivery

This work is split into two issues, after ADR 0031's core change and #64, because all three touch `packages/core`:

1. **Scan index** (#66): core schema; reporter append, read and lock; writers in the CLI, bridge, MCP tools, Playwright reporter and desktop app; `clear-a11y history`; docs.
2. **Coverage map** (#67): `discoverPages`, `computeCoverage`, `toCoverageHtml`, `clear-a11y coverage`, the dogfood scan, docs.

## Unresolved questions

- Should the desktop app get a "project folder" setting so its entries go into that project's index?
- Should the MCP server offer a `get_coverage` tool, so an agent can pick the next pages to scan?
- How should coverage work for repo targets (stories and files) and app targets (screens)?
- Is `scan --uncovered` wanted, a scan of only the pages `coverage` lists as not scanned or stale?
