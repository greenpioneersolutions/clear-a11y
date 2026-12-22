# GDS accessibility tool audit test pages

- **Source:** <https://github.com/alphagov/accessibility-tool-audit> (branch `gh-pages`, commit `e9e46115caf55f07a9302a5ee187687870510a09`, 2019-05-22)
- **Published issue list:** [`tests.json`](tests.json) and <https://alphagov.github.io/accessibility-tool-audit/test-cases.html>
- **License:** MIT, Crown Copyright (Government Digital Service). See [LICENSE](LICENSE).
- **Retrieved:** 2026-12-05
- **Changes:** none. Files are copied as they are.

## What is here

| Path | What it is |
|---|---|
| `site/tests/*.html` | The 142 test pages. Each holds one barrier, named in `tests.json`. |
| `site/example-pages/*.html` | Whole pages that some tests link to: missing or empty `lang` and `<title>`, a keyboard trap. |
| `site/assets/` | Only the scripts, styles and images the pages above load. |
| `tests.json` | GDS's own list of the 142 barriers, with the example markup and how the 2017 tools scored. |
| `wcag-map.json` | **Ours.** The WCAG 2.2 criteria an auditor would log for each GDS test, or why it is not scored. |

## How it becomes expected findings

GDS names each barrier but does not map it to WCAG. `wcag-map.json` does that from the test's name and example markup only, written before Clear A11Y scanned these pages. Items that are Level AAA, advisory (no WCAG success criterion) or impossible to evaluate offline are listed as excluded with the reason; 81 of the 142 items are scored (61 are excluded). When a test page only links to an example page, the issue is placed on the example page, so `example-pages/empty.html` carries both the empty `lang` and the empty `<title>`.

Each test page holds a single barrier, so the issue's selector is `*`: any finding on that page that shares a success criterion matches. Every finding counts, so a `violation` with another criterion is a false positive.

A few pages embed third-party media (YouTube, a remote video and audio file). The benchmark runs offline and blocks those requests, so only the markup is evaluated, as noted on those issues.

Regenerate with `node fixtures/scripts/external-expected.mjs`.
