# W3C WAI Before and After Demonstration (BAD)

- **Source:** <https://www.w3.org/WAI/demos/bad/> (pages and reports dated 2012)
- **Published issue list:** the WCAG 2.0 evaluation report of each page, for example <https://www.w3.org/WAI/demos/bad/before/reports/home.html>
- **License:** W3C Document License and W3C Software License, as the pages' footer states. See [LICENSE.md](LICENSE.md).
- **Retrieved:** 2026-12-05
- **Changes:** none. Files are copied as they are, at the same paths they have on w3.org, so their links work offline.

## What is here

| Path | What it is |
|---|---|
| `site/WAI/demos/bad/before/{home,news,tickets,survey}.html` | The four inaccessible pages. |
| `site/WAI/demos/bad/after/{home,news,tickets,survey}.html` | The same four pages, made accessible. |
| `site/WAI/demos/bad/{before,after}/reports/*.html` | W3C's evaluation report for each page: every WCAG 2.0 success criterion marked Pass or Fail, with the failure techniques. |
| `site/WAI/demos/bad/{css,img,js}`, `before/img`, `after/img` | The styles, images and scripts the pages load. |

## How it becomes expected findings

Each A or AA criterion a report marks **Fail** is one expected issue on that page. The reports name failure techniques, not elements, so the selector is `*`: any finding on the page with that criterion matches. The four "after" pages pass every criterion, so any finding on them is noise.

The reports evaluate WCAG 2.0. Each page's `scope` is the 37 WCAG 2.0 A/AA criteria (4.1.1 Parsing is obsolete in WCAG 2.2). Findings on criteria added in WCAG 2.1 and 2.2, such as reflow or target size, are counted as "outside the source's scope", not as false positives, because the report makes no claim about them. Level AAA failures and 4.1.1 are listed as excluded.

The pages also carry the W3C demo's own header and navigation, which the reports do not cover. Findings there count like any other, as they would in a real audit of these pages.

Regenerate with `node fixtures/scripts/external-expected.mjs`.
