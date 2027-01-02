# ADR 0032: Page facts in the scan result

- Status: Proposed, deferred (2027-01-01)
- Date: 2026-12-09

> **Deferred.** [RFC 0003](../rfcs/0003-atlas.md) was narrowed on 2027-01-01 (#123): Atlas v1 is the accessibility core only, and it doesn't need page facts. This ADR stays on record, unchanged, as the starting point for a later RFC on technology, SEO, network and freshness facts, once Atlas v1 is in use. Until then `ScanResult` gains no `facts` field, no `@clear-a11y/facts` package is built, and the runner doesn't change. If that later RFC keeps only some fact layers (for example freshness or framework detection), this ADR is revised to match before it's accepted.

## Context

The first draft of [RFC 0003](../rfcs/0003-atlas.md) proposed Atlas, a place to see every scan across sites, clients and versions. For each page, Atlas shows more than accessibility findings: what the page is built with and whether that is end-of-life, basic SEO metadata, the hosts and API paths it calls, and how fresh it is. Users want to search across all of this ("pages that haven't changed in two years", "pages still on jQuery 1.x").

That information is cheap to collect while the runner already has the page open, and impossible to recover afterwards from `report.json`. `ScanResult` has no place for it today: `pages` holds only the URL, viewport, states, title and error of each page.

Constraints:

- `report.json` (`ScanResult`) is canonical and public. SARIF and the HTML report are derived from it (`docs/reports.md`).
- The engine contract is `run(ctx): Promise<Finding[]>`, and engines never import each other (AGENTS.md).
- Deterministic first. Nothing here needs AI.
- No network at test time. Contributors build and test offline.
- Privacy: reports stay on the user's machine unless they upload them (RFC 0003 enrollment). Run analytics events carry none of this (ADR 0004, ADR 0026).

## Decision

1. **A `facts` field on each scanned page.** `ScannedPageSchema` in `@clear-a11y/core` gains an optional `facts: PageFacts`. Facts describe the page as it loaded, in its default state, at that viewport. They are not collected per state. The field is optional, so the `ScanResult` schema version doesn't change: older reports parse, and older Clear A11Y versions drop the field when they read a newer report.

2. **The `PageFacts` shape** (strict schemas in core; every list is capped so a hostile page can't bloat the report):

   ```ts
   interface PageFacts {
     v: 1;
     tech: TechDetection[]; // at most 50
     seo: SeoFacts;
     network?: NetworkFacts; // omitted when facts.network is off
     freshness: FreshnessFacts;
     errors?: { part: 'tech' | 'seo' | 'network' | 'freshness'; message: string }[];
   }

   interface TechDetection {
     name: string; // "jQuery", "Next.js", "WordPress"
     version?: string; // only when the page exposes it
     category: 'framework' | 'library' | 'cms' | 'platform' | 'server' | 'analytics' | 'other';
     confidence: number; // 0..1
     evidence: string; // which signal matched, e.g. "global jQuery.fn.jquery = 1.12.4"
     endOfLife?: { since?: string; supportedUntil?: string; source: 'endoflife.date' };
   }

   interface SeoFacts {
     httpStatus?: number;
     title?: string;
     description?: string;
     canonical?: string;
     lang?: string;
     robots?: string; // meta robots plus X-Robots-Tag
     h1Count: number;
     outline: { level: number; text: string }[]; // at most 100 headings, text at most 200 chars
     openGraph: boolean;
     twitterCard: boolean;
     jsonLdTypes: string[];
     hreflang: string[];
   }

   interface NetworkFacts {
     requests: number;
     bytes: number;
     byType: Record<string, { requests: number; bytes: number }>;
     hosts: { host: string; firstParty: boolean; requests: number }[]; // at most 100
     endpoints: { method: string; host: string; path: string; type: string; count: number }[]; // at most 200
   }

   interface FreshnessFacts {
     lastModified?: string; // Last-Modified header
     dateModified?: string; // JSON-LD dateModified or article:modified_time
     datePublished?: string;
     copyrightYear?: number;
     contentHash: string; // SHA-256 of the normalized main text
     estimate?: { date: string; basis: 'header' | 'structured-data' | 'meta' | 'copyright' };
   }
   ```

   Whether a page is in the site's `sitemap.xml` is not a page fact. It belongs to the site, and Atlas and the coverage map (RFC 0002) already read the sitemap.

3. **A collector, not an engine.** A new project, `@clear-a11y/facts` (`type:engine`, `scope:facts`, `publish:public`, because the public runner depends on it), exports `collect(ctx): Promise<PageFacts>`. It has the engine tags, so it obeys the same boundaries: it depends only on data-access and util projects, and no engine imports it. Its contract is different because it produces facts, not findings: facts have no tier and are never turned into findings. `@clear-a11y/runner` starts its network listener before the default-state navigation and calls `collect` once per page and viewport.

4. **Collection is read-only.** It uses the DOM, response headers and the requests Playwright already observes during the visit. It makes no extra requests.

5. **Privacy rules for network facts.**
   - Query strings and fragments are dropped.
   - Path segments that look like ids (digits, UUIDs, long hex or base64 tokens) become `:id`.
   - Request and response bodies and headers other than content type are never read or stored.
   - First- or third-party is decided against the page's registrable domain, using a bundled public suffix list.

6. **Tech signatures are our own.** They live as JSON in `@clear-a11y/facts`. Signals:
   - page globals and their version properties;
   - attributes such as `ng-version`;
   - the generator meta tag;
   - versions in script URLs;
   - the `x-powered-by` and `server` headers.

   Each signature has a unit test against fixture HTML.

7. **End-of-life data is bundled.** A committed JSON file is generated from endoflife.date by a maintainer script (`nx run facts:update-eol`), not by the build. Lookups are offline and deterministic.

8. **Configuration.** `facts.enabled` (default `true`) and `facts.network` (default `true`) in the config schema. `--no-facts` on `scan`.

9. **Where facts are not collected.**
   - Solo mode in the Chrome extension (axe-core only).
   - Repo and native app targets.
   - The Playwright fixture. It scans inside the user's test, after their own navigation, so the collector can't observe the page load.

10. **A facts error never fails a scan.** It is recorded in `facts.errors` for that part, and the other parts are still collected.

## Consequences

- Atlas (RFC 0003) and the coverage map (RFC 0002) can show tech, SEO, network and freshness for each page, and search across them.
- `report.json` grows. The caps above bound it: about 30 KB per page view at most, usually far less.
- Public API changes, which go in the changelog:
  - `@clear-a11y/core`: `PageFacts` and its parts, and `ScannedPage.facts`;
  - the new `@clear-a11y/facts` package;
  - the `facts` config options and `--no-facts`.

  The Finding schema does not change.

- The HTML report gains a per-page facts panel in the report redesign (RFC 0003). SARIF ignores facts.
- The benchmark is unaffected, because facts never become findings. `bench:run` must show no change, and the facts pull request records that.
- New maintenance: the signature list and the end-of-life file need refreshing. Stale data makes facts less complete but never causes a wrong finding.
- `NOTICE` gains entries for the end-of-life data and the public suffix list (MPL-2.0), once their licences are confirmed.

## Alternatives considered

- **Facts as findings.** For example, a `needs-review` finding for "jQuery 1.12 is end-of-life". Rejected. Outdated tech, missing meta descriptions and old content are not accessibility barriers. Mixing them in would distort the tiers, CI exit codes and the benchmark.
- **A separate `facts.json` next to `report.json`.** Rejected. Every consumer (Atlas, the coverage map, the HTML report, the MCP tools) would need to find and pair two files. Uploads and retests would need to carry both.
- **Facts per state, not per page.** Rejected for now. Most facts (tech, SEO, network, freshness) come from the page load, and states change the DOM, not the stack. It can be added later as an optional per-state field.
- **Wappalyzer's fingerprint data.** Rejected. It is no longer openly licensed, and the open forks we know of may be GPL, which doesn't fit an Apache-2.0 package.
- **Fetching end-of-life data at scan time.** Rejected. Scans must work offline and give the same result for the same input.
