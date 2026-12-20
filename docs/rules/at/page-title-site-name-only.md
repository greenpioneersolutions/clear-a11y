---
id: at/page-title-site-name-only
title: Page title names only the site, not the page
engine: engine-at
wcag: [2.4.2]
tier: needs-review
---

# Page title names only the site, not the page

**Rule:** `at/page-title-site-name-only` · **WCAG:** 2.4.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

An inner page whose title is only the site's name:

```html
<title>Northwind Gardens</title>
...
<a class="logo" href="/">Northwind Gardens</a>
<h1>Delivery and returns</h1>
```

or only the site part of its heading:

```html
<title>University of Arkham</title>
...
<h1>Search results for "accessibility" at the University of Arkham</h1>
```

The rule compares the title with the page's main heading: the first visible `<h1>` that isn't only a logo link, and the first heading in `<main>`. It reports when the page isn't the home page and the title is:

1. **The site name.** Its words are exactly the name of a link to the home page: a link to `/`, a link with `rel="home"`, or a link marked or drawn as the logo (`logo` or `brand` in its class or id, or in its image's class, id, alt or file name). The heading must say something else.
2. **The site part of the heading.** Its words are exactly the part of the heading after "at", "from" or a separator (`|`, `–`, `:`), and the heading has at least two more words that the title leaves out.

Words are compared without case or punctuation, words like "the", "of" and "home" are left out, and plurals and "-ing" forms match ("ferns" and "fern"). The page is the home page when its address is `/`, `/index.html`, `/home` or a language folder such as `/en/`, or when a home link points at the page itself. The home page may be titled with the site name alone. Pages with no heading are skipped, and so are titles and headings in Chinese, Japanese, Thai and other scripts written without spaces. The rule reads the title once per page, in the default state.

When a scan covers several pages and more than one of them gets this question about the same title, they share a cause (one template), so the runner asks once: one finding, on the first of those pages in scan order, whose question names every page and whose `evidence.data.pages` lists them.

A title that shares no word at all with the heading isn't reported by this rule: titles that describe the page in other words are common, and code can't tell them from wrong ones. That judgment is left to the AI layer.

## Who it affects

Every page titled with the site name sounds the same when a screen reader announces its title, and looks the same in browser tabs, history and bookmarks. Screen reader users don't hear which page they reached, and people with many tabs open, or with memory or attention difficulties, can't tell the pages apart.

## Tier

`needs-review`. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes the page's topic or purpose, and failure [F25](https://www.w3.org/WAI/WCAG22/Techniques/failures/F25) covers a title that doesn't identify the page. ACT rule [`c4a8a4`](https://www.w3.org/WAI/standards-guidelines/act/rules/c4a8a4/) fails a search results page titled only "University of Arkham" (failed example 3). But a site name can be a fair title, for example on a one-page site, so a person decides. It asks: "Does the title "Northwind Gardens" say what this page is, so someone could tell it apart from the site's other pages?"

## Evidence

`evidence.data` has the title, the heading it was compared with, which case matched (`basis`: `site-name` or `heading-site-part`) and, for `site-name`, the home link's name.

## How to fix

Start the title with what the page is, then the site name.

```html
<title>Delivery and returns – Northwind Gardens</title>
<title>Search results for "accessibility" – University of Arkham</title>
```

In a single-page app, set the title on every route (see [`at/page-title-default`](page-title-default.md) for React, Next.js, Angular and Vue).

## Examples

- Barrier, site name from the logo: [`fixtures/site/at/page-title-site-name-only.html`](../../../fixtures/site/at/page-title-site-name-only.html)
- Barrier, site part of the heading: [`fixtures/site/at/page-title-site-name-only-heading.html`](../../../fixtures/site/at/page-title-site-name-only-heading.html)
- Correct pattern, page name first: [`fixtures/site/at/page-title-site-name-only-ok.html`](../../../fixtures/site/at/page-title-site-name-only-ok.html)
- Correct pattern, home page: [`fixtures/site/at/page-title-site-name-only-home-ok.html`](../../../fixtures/site/at/page-title-site-name-only-home-ok.html)
