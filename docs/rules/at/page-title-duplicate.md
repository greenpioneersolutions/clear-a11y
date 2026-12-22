---
id: at/page-title-duplicate
title: Different pages share one title
engine: runner
wcag: [2.4.2]
tier: needs-review
---

# Different pages share one title

**Rule:** `at/page-title-duplicate` · **WCAG:** 2.4.2 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

Two or more pages of one scan that have the same title but are different pages:

```html
<!-- /help/delivery -->
<title>Help – Northwind Gardens</title>
<h1>Delivery</h1>

<!-- /help/returns -->
<title>Help – Northwind Gardens</title>
<h1>Returns</h1>
```

One page view can't see this, so the runner checks it after the last page of a scan. It reads each page's title, its main heading (the first `<h1>` in `<main>`, else the first `<h1>`) and the start of its main text once, in the default state of the first viewport. Then it groups the pages by title (case and extra spaces ignored) and reports a group when:

- it has at least two different pages. Addresses that differ only by a query string or a fragment are one page (`/products?page=2` and `/products#filters` are the products page), and so are `/help/`, `/help` and `/help/index.html`.
- their main heading or main text differs. The same content at two addresses is one page with two addresses, not two pages with one title.

Empty titles are left to [`static/document-title`](../static/document-title.md). The rule reports **one finding per shared title**, on the first of those pages in scan order, and lists every page with its heading in `evidence.data.pages`. When another finding already names the cause of the shared title, this rule adds nothing: [`at/page-title-site-name-only`](page-title-site-name-only.md) (the site name on every inner page) or [`at/page-title-route-unchanged`](page-title-route-unchanged.md) (a single-page app that never sets the title). Their findings, collapsed into one, list the pages.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

**In Playwright tests**, the [`@clear-a11y/playwright`](../../playwright.md#page-titles-across-a-test) reporter runs the same comparison over the titles every test recorded (one view per scan, and per navigation with `autoScan: 'navigation'`). It takes pages in address order, since tests finish in any order, so the finding lands on the same page in every run.

The rule id is under `at/`, with the other page-title rules, but the finding's `engine` is `runner`: the runner's site pass produces it, not engine-at. It runs only when engine-at is part of the scan (`--engines at`).

## Who it affects

A screen reader announces the title first when a page opens, and the title is what everyone sees in browser tabs, history and bookmarks. Pages that share a title sound and look the same, so screen reader users can't tell which page they reached, and people with several tabs open, or with memory or attention difficulties, can't tell the tabs apart.

## Tier

`needs-review`. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes each page's topic or purpose, and says a title that is unique within the site may also help; it doesn't require unique titles. A shared title can still describe each page (two views of one report), so a person decides. It asks once for all the pages: "3 pages are all titled "Help – Northwind Gardens": /help/delivery, /help/returns, /help/faq. Does that title say what each of them is, so someone could tell them apart?"

## Evidence

`evidence.data` has the shared `title`, `pageCount`, and `pages`: each page's address and main heading (at most 50 pages).

When links on other scanned pages point at these pages, `evidence.data.incomingLinks` lists their texts for each page, the question starts with them, and the fix suggests a title for each page from them ([what other pages call a page](page-title-unlike-links.md#evidence)).

In [guided review](../../review.md#titles-headings-and-labels), every 2.4.2 question shows a table of every scanned page's address, title and main heading, so the titles can be compared in one place.

## How to fix

Give each page a title that starts with what that page is, then the site name. The page's main heading is usually the right start:

```html
<title>Delivery – Northwind Gardens</title> <title>Returns – Northwind Gardens</title>
```

Pages built from one template still need their own titles: set the title from the page's heading or data, not once in the layout. For React, Next.js, Angular and Vue, see [`static/document-title`](../static/document-title.md).

## Examples

- Barrier (a set of three pages, logged on the first): [`fixtures/site/at/page-title-duplicate/delivery.html`](../../../fixtures/site/at/page-title-duplicate/delivery.html) and [`returns.html`](../../../fixtures/site/at/page-title-duplicate/returns.html)
- Correct pattern: [`fixtures/site/at/page-title-duplicate-ok/`](../../../fixtures/site/at/page-title-duplicate-ok/index.html), every page titled after its heading
