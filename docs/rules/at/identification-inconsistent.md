---
id: at/identification-inconsistent
title: The same link has different names on different pages
engine: runner
wcag: [3.2.4]
tier: likely
---

# The same link has different names on different pages

**Rule:** `at/identification-inconsistent` · **WCAG:** 3.2.4 · **Tier:** `likely` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A link in the parts of the page that repeat across a site (the header, menus, footer) that goes to the same place on several pages of one scan, but has names with no word in common:

```html
<!-- index.html -->
<a id="basket-link" href="#basket">Basket (2 items)</a>

<!-- products.html: the same link, renamed -->
<a id="basket-link" href="#basket">Your bag (2 items)</a>
```

The runner reads every link and button once per page (default state, first viewport) with its accessible name (from `aria-labelledby`, `aria-label`, its text and image `alt` text, or `title`). After the last page it groups the links by where they go, the same way [`at/navigation-order-inconsistent`](navigation-order-inconsistent.md) does, and compares their names across pages.

- **Only the repeated parts of a page.** On a page with a `<main>` landmark, links outside it; on a page without one, links inside a header, nav, footer, aside or a landmark role. Links in the main content are about that page (a "Read our delivery policy" link and a "Delivery" menu item can both be right).
- **Consistent, not identical.** Names are compared by their words, without case, punctuation or numbers, and two names agree when one has all the words of the other: "Basket (2 items)" and "Basket (0 items)", "Home" and "Home page", "Help" and "Help (current page)" all agree. "Basket" and "Your bag", or "Search" and "Find", don't.
- A page that gives one destination two names that don't agree with each other (a logo named "Northwind" and a "Home" link, both to `/`) has no single name for it, so that page is left out for that destination.

Pages are grouped by name, the largest group is the reference (on a tie, the group of the earliest page in scan order), and the finding goes on each other page, on the link, naming the name used on the reference page. At most 10 findings per page.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

Screen reader users hear a control's name, and voice control users say it ("click Basket"). When the same control has another name on the next page, they can't find it by the name they learned, and may think the site has two different features. People with cognitive disabilities rely on familiar names too.

## Tier

`likely`. The destination is the same, which is strong evidence of the same function, but [Understanding 3.2.4 Consistent Identification](https://www.w3.org/WAI/WCAG22/Understanding/consistent-identification.html) asks for consistent names for components with the _same functionality_, and a link to one address can serve different purposes in a different context. A person confirms it. The rule is never a `violation`.

## Evidence

`evidence.data` has the `destination` (the document and fragment the link opens), this page's `name`, the `referenceName` and `referencePage`, and how many pages agree with the reference (`pagesAgreeing`).

## How to fix

Give a control that does the same thing the same name on every page. Render it from one shared component, and keep its visible text, `alt` text and `aria-label` the same. Parts that change, like a count, are fine as long as the words that identify the control stay:

```html
<a id="basket-link" href="#basket">Basket (2 items)</a>
```

## Examples

- Barrier (a set of two pages; the finding is on the products page): [`fixtures/site/wcag/3-2-4-consistent-identification/products.html`](../../../fixtures/site/wcag/3-2-4-consistent-identification/products.html) and [`index.html`](../../../fixtures/site/wcag/3-2-4-consistent-identification/index.html)
- Correct pattern: [`fixtures/site/wcag/3-2-4-consistent-identification-ok/index.html`](../../../fixtures/site/wcag/3-2-4-consistent-identification-ok/index.html), the basket link named "Basket" on every page
