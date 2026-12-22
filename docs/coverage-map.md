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

If you give the map a page sample (`--sample`; see [scanned or represented](#scanned-or-represented)), a not-scanned page view can also be **Represented, not scanned**: the sample left its page out, and the sampled page of the same template was scanned at that viewport.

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
- with `--sample` only: `sample` (the sample file and its seed), `summary.represented`, and `representedBy` on each represented view: the URL of the sampled page that stands for it. A represented view keeps the status `not-scanned`, and `summary.represented` is already counted in `summary["not-scanned"]`.

Use it to drive the next round. For example, this scans every page with a page view that isn't covered:

```sh
clear-a11y scan $(jq -r '.pages[] | select(any(.views[]; .status != "covered")) | .url' .clear-a11y/coverage/coverage.json)
```

## When to use other options

- **You already know the pages.** Use `--urls pages.txt` (one URL per line) instead of crawling. With `--no-discover`, the map lists only the pages already in the index. Neither fetches anything.
- **Your audit window is shorter or longer.** Set `--max-age <days>`.
- **The scans are in another index**, for example the desktop app's. Pass `--index <file>`.

Every flag is described in the [CLI guide](/guides/cli/#coverage-map). The [scan history](/guides/cli/#scan-history) section explains what the index records, and how to prune it or turn it off.

## Choose a sample first (WCAG-EM)

A real audit can't test every page. The W3C's [WCAG-EM](https://www.w3.org/TR/WCAG-EM/) method picks a sample instead (step 3): the common pages, the pages of essential flows, an example of each kind of page, and a few random pages. `clear-a11y sample` proposes one:

```sh
clear-a11y sample https://example.com/ --essential /cart,/checkout
```

It finds the site's pages the same way `coverage` does, loads each one once, and groups them into **templates**: pages that share a layout, such as every product page of a shop. Two pages share a template when their DOM structure is alike (the tree of tags and ARIA roles, with text, ids and classes left out, and the header, navigation and footer that every page shares counting for little) and, for pages that are only somewhat alike, when their URLs follow the same pattern, such as `/products/:n`. Then it picks:

1. **Common pages:** the home page, and the contact, help, legal (privacy, terms, cookies) and accessibility statement pages when it finds them, by their URL or title.
2. **Essential flows:** the pages you name with `--essential`, as URLs or paths. They're always in the sample, even if the crawl didn't find them.
3. **One page of each template** (`--per-template 2` for two: the first page found, then the one least like it). A common or essential page counts for its template.
4. **Random pages:** an extra 10% of the pages above, rounded up (`--random <percent>`), from the pages left over.

The random pages come from a seed. The command prints it and records it in `sample.json`; run it again with `--seed <seed>` on the same pages and you get the same sample.

It writes two files to `.clear-a11y/sample` (`--out` to change):

- `sample.txt`: the sampled URLs, one per line. Scan them with `clear-a11y scan $(cat .clear-a11y/sample/sample.txt)`, and see how far you've got with `clear-a11y coverage https://example.com/ --sample .clear-a11y/sample/sample.json` (next section).
- `sample.json`: the seed and settings, every template with its pages, the sample with the reason each page is in it (`common`, `essential`, `template`, `random`), and `coveredBy`: for each page left out, the sampled page of its template that stands for it.

To review the sample page by page, scan it and pass `sample.json` to guided review: `clear-a11y review .clear-a11y/report.json --sample .clear-a11y/sample/sample.json`. The review walks the sampled pages in order, asks you to mark each one reviewed after its findings, and its audit report states the sample and how much of it was reviewed. See [walk a page sample](review.md#walk-a-page-sample-wcag-em).

**A sample is a proposal.** Template grouping is a heuristic: check the templates in `sample.json`, and add pages with `--essential` when a page matters more than its template suggests. A page covered by its template's representative still needs its own content checked (its images, headings and link text), so a clean representative doesn't make the other pages accessible. Pages that didn't load are grouped by URL pattern only, and the command says how many.

## Scanned or represented

Once you've scanned a sample, draw the map with it:

```sh
clear-a11y coverage https://example.com/ --sample .clear-a11y/sample/sample.json
```

The map then lists every page the sample was chosen from (unless you also pass `--urls` or `--no-discover`, which choose the pages as usual), and fetches nothing. Each page view is one of two kinds:

- **Scanned:** a saved scan lists the page view itself. It gets a status from the list above: covered, partial or stale.
- **Represented, not scanned:** no saved scan lists it, but the sample left the page out because another page of the same template stands for it (`coveredBy` in `sample.json`), and that sampled page's `default` state was scanned at the same viewport. The row names the sampled page.

A represented page view was **not tested**. Clear A11Y never loaded it. A shared template means the page has the same layout, header, navigation and components as its sampled page, so a barrier in those parts is likely on both. But the page's own content wasn't checked: its images and their text alternatives, its headings, its link text, its forms and anything else that differs from page to page. That's why the map shows represented as its own state, never as covered, and why the summary counts it apart from both covered and not scanned. When a represented page matters on its own, scan it, or add it to the sample with `--essential`.

A page view stays plain **Not scanned** when its page is in the sample but not yet scanned, when the sample doesn't list its page, or when its sampled page hasn't been scanned at that viewport yet. Only the `default` state is represented: states such as an open menu are recorded per page by the scans that found them.

## Limits

- Coverage is for URL scans only. Repo and app scans in the index are ignored.
- The map shows what was checked, not what was found. For findings, open the reports it lists, or check fixes against a report with [retest](/guides/retest/).
- The index lists the URLs you scanned and never leaves your machine. Keep `.clear-a11y/` out of version control.

The design is in [RFC 0002](rfcs/0002-scan-index-and-coverage.md).
