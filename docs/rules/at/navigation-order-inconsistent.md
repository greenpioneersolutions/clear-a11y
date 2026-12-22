---
id: at/navigation-order-inconsistent
title: Navigation repeated across pages lists its links in a different order
engine: runner
wcag: [3.2.3]
tier: likely
---

# Navigation repeated across pages lists its links in a different order

**Rule:** `at/navigation-order-inconsistent` · **WCAG:** 3.2.3 · **Tier:** `likely` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A navigation menu that repeats on several pages of one scan, with the links it shares with the other pages in a different order on some of them:

```html
<!-- index.html -->
<nav id="site-nav" aria-label="Main">
  <a href="index.html">Home</a> <a href="products.html">Products</a>
  <a href="#delivery">Delivery</a> <a href="#contact">Contact</a>
</nav>

<!-- products.html: the same links, in another order -->
<nav id="site-nav" aria-label="Main">
  <a href="products.html">Products</a> <a href="#contact">Contact</a> <a href="index.html">Home</a>
  <a href="#delivery">Delivery</a>
</nav>
```

One page view can't see this, so the runner checks it after the last page of a scan. It reads each page's navigation landmarks (`<nav>` and `role="navigation"`) once, in the default state of the first viewport, with their links in order. Collapsed menus count: a menu that is hidden until opened is still the same navigation.

- Links are compared by where they go: the document they open (a query string that changes the page counts, tracking parameters, an index file name and a trailing slash don't) and the fragment. A same-page link such as `#contact` is compared by its fragment, unless it points into the page's own content (a table of contents or a skip link), which is not part of a repeated menu.
- Two navigations on different pages are the same navigation when they share at least 3 links, and at least half the links of the smaller one, so a breadcrumb or a footer menu is never compared with the main menu.
- Only the **relative order** of the shared links counts. A page may add links (a section menu) or leave some out (the current page), as the [Understanding document](https://www.w3.org/WAI/WCAG22/Understanding/consistent-navigation.html) allows.

Pages are grouped by the order they agree on, and the largest group is the reference (on a tie, the group of the earliest page in scan order). The finding goes on each page whose order differs, on the navigation landmark, and names the page it was compared with. Pages are compared within one origin only.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

People who use a screen reader, screen magnification or keyboard learn where a link sits in a menu ("Contact is the last item") and use that to move quickly. People with memory or attention difficulties rely on the same layout too. When the order changes between pages, they have to read the whole menu again on every page.

## Tier

`likely`. The order is measured, but [Understanding 3.2.3 Consistent Navigation](https://www.w3.org/WAI/WCAG22/Understanding/consistent-navigation.html) allows a change the user starts (a "sort the menu" setting, or links reordered by a user preference), and the runner can't tell that apart. A person confirms it. The rule is never a `violation`.

## Evidence

`evidence.data` has the shared links in this page's order (`order`) and in the reference page's (`referenceOrder`), the `referencePage`, and how many pages agree with the reference (`pagesAgreeing`).

## How to fix

Render the navigation from one shared component or list, so every page gets the same links in the same order:

```html
<nav aria-label="Main">
  <a href="index.html">Home</a> <a href="products.html">Products</a>
  <a href="#delivery">Delivery</a> <a href="#contact">Contact</a>
</nav>
```

Pages may add links or leave some out, and mark the current page with `aria-current="page"`, but the links they share keep their relative order.

## Examples

- Barrier (a set of two pages; the finding is on the products page): [`fixtures/site/wcag/3-2-3-consistent-navigation/products.html`](../../../fixtures/site/wcag/3-2-3-consistent-navigation/products.html) and [`index.html`](../../../fixtures/site/wcag/3-2-3-consistent-navigation/index.html)
- Correct pattern: [`fixtures/site/wcag/3-2-3-consistent-navigation-ok/index.html`](../../../fixtures/site/wcag/3-2-3-consistent-navigation-ok/index.html), the same menu in the same order on every page
