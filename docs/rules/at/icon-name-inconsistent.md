---
id: at/icon-name-inconsistent
title: The same icon labels controls with different names
engine: runner
wcag: [3.2.4]
tier: needs-review
---

# The same icon labels controls with different names

**Rule:** `at/icon-name-inconsistent` · **WCAG:** 3.2.4 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A button or link that shows only an icon or image (no text of its own) uses the same icon on several pages of one scan, but its accessible name has no word in common with its name on the other pages:

```html
<!-- index.html -->
<button id="search-button" type="submit">
  <img src="/_assets/search-icon.svg" alt="Search" width="24" height="24" />
</button>

<!-- offers.html: the same icon, another name -->
<button id="search-button" type="submit">
  <img src="/_assets/search-icon.svg" alt="Find" width="24" height="24" />
</button>
```

The icon is the image's address (an `<img>` inside the control, an `<input type="image">`, or an SVG `<use>` reference). Like [`at/identification-inconsistent`](identification-inconsistent.md), only controls in the repeated parts of a page count (outside `<main>`, or in a header, nav, footer or aside on a page without one), names agree when one has all the words of the other, and the finding goes on the pages outside the largest group. Links already compared by their destination are left to that rule: this one covers buttons, and links whose destination no other page shares.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

Screen reader and voice control users know a control by its name. If the magnifier button is "Search" on one page and "Find" on the next, they look for, or say, the wrong word.

## Tier

`needs-review`. The same icon doesn't prove the same function: [Understanding 3.2.4 Consistent Identification](https://www.w3.org/WAI/WCAG22/Understanding/consistent-identification.html) gives the example of one check mark icon meaning "approved" on one page and "included" on another, where different names are right. A person decides. The question names both names and both pages, for example: "The icon search-icon.svg labels a control named "Find" on this page and "Search" on /index.html. Do the two controls do the same thing?" If they do, the names should match.

## Evidence

`evidence.data` has the `icon` address, this page's `name`, the `referenceName` and `referencePage`, and how many pages agree with the reference (`pagesAgreeing`).

## How to fix

When the controls do the same thing, give them the same name on every page:

```html
<button id="search-button" class="icon-button" type="submit">
  <img src="/_assets/search-icon.svg" alt="Search" width="24" height="24" />
</button>
```

When they do different things, give each its own icon and its own name.

## Examples

- Barrier (a set of two pages; the question is on the offers page): [`fixtures/site/at/icon-name-inconsistent/offers.html`](../../../fixtures/site/at/icon-name-inconsistent/offers.html) and [`index.html`](../../../fixtures/site/at/icon-name-inconsistent/index.html)
- Correct pattern: [`fixtures/site/at/icon-name-inconsistent-ok/index.html`](../../../fixtures/site/at/icon-name-inconsistent-ok/index.html), the search button named "Search" on every page
