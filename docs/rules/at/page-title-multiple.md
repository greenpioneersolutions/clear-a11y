---
id: at/page-title-multiple
title: More than one title element, and the first one fits the page less well
engine: engine-at
wcag: [2.4.2]
tier: needs-review
---

# More than one title element, and the first one fits the page less well

**Rule:** `at/page-title-multiple` · **WCAG:** 2.4.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A page with two `<title>` elements, where the second one is the right one:

```html
<head>
  <title>Delivery and returns – Northwind Gardens</title>
  <!-- added by the page, after the layout's -->
  <title>Fern care guide – Northwind Gardens</title>
</head>
```

Browsers use the first `<title>` in the document and ignore the rest, so this page is announced and shown in its tab as "Delivery and returns". It often happens when a layout and a page each add a title, or a server-rendered title and a client-side head manager both write one.

The rule reads the text of every HTML `<title>` in the document (SVG `<title>` elements name graphics and are left out). Empty titles and titles with the same text count once. It counts how many of each title's words appear on the page (the main heading and the start of the visible text; words like "the" and "page" are left out, and "ferns" matches "fern"). It reports when a later title shares more words with the page than the first. When the page has no text to compare with, it reports any later title that differs. The rule reads the titles once per page, in the default state.

When a scan covers several pages and more than one of them gets this question about the same title, they share a cause (one template), so the runner asks once: one finding, on the first of those pages in scan order, whose question names every page and whose `evidence.data.pages` lists them.

## Who it affects

Screen reader users hear the first title when the page opens, and everyone sees it in the browser tab, history and bookmarks. When it is a leftover title for another page, people are told they are somewhere they are not.

## Tier

`needs-review`. More than one `<title>` is invalid HTML, but only the first one matters for [2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html), and whether that one describes the page is a judgment. Sharing fewer words with the page is a strong hint, not proof (ACT rule [`c4a8a4`](https://www.w3.org/WAI/standards-guidelines/act/rules/c4a8a4/), failed example 2; passed example 2 has a correct first title and is not reported). It asks: "Does "Delivery and returns – Northwind Gardens" say what this page is about?"

## Evidence

`evidence.data` has every title in document order, the one browsers use (`used`), the later one that fits better (`better`) and how many words each shares with the page.

## How to fix

Keep one `<title>`, in the `<head>`, and make it the one that names the page. Remove the layout's title, or let the page set it through your framework's head manager so only one is written: Next.js `metadata`, React 19's `<title>` (which it moves into the head), `react-helmet`, Vue's `useHead`, or Angular's `Title` service.

```html
<head>
  <title>Fern care guide – Northwind Gardens</title>
</head>
```

## Examples

- Barrier: [`fixtures/site/at/page-title-multiple.html`](../../../fixtures/site/at/page-title-multiple.html)
- Correct pattern: [`fixtures/site/at/page-title-multiple-ok.html`](../../../fixtures/site/at/page-title-multiple-ok.html)
