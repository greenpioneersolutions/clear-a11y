---
id: at/multiple-ways-missing
title: The pages of a site offer no navigation, search or site map
engine: runner
wcag: [2.4.5]
tier: needs-review
---

# The pages of a site offer no navigation, search or site map

**Rule:** `at/multiple-ways-missing` · **WCAG:** 2.4.5 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A set of pages that link to each other, where the only way to find a page is to follow those links. For example, help pages joined by a chain of "Next" links, with no menu, no search and no site map:

```html
<!-- index.html -->
<main>
  <h1>Help centre</h1>
  <p><a href="delivery.html">Next: Delivery</a></p>
</main>

<!-- delivery.html -->
<main>
  <h1>Delivery</h1>
  <p><a href="returns.html">Next: Returns</a></p>
</main>
```

The runner reads each page once (default state, first viewport): every link and button, every navigation landmark, and whether the page has a search landmark or field or marks itself as a step in a process. After the last page, for each site (origin) of the scan:

1. It leaves out pages that are a step in, or the result of, a process, which 2.4.5 exempts: a page with `aria-current="step"`, a list or navigation labelled as steps or progress, the text "Step 2 of 4", a checkout, payment or confirmation address (`/checkout`, `/payment`, `/thank-you`), or a title or main heading such as "Checkout", "Review your order" or "Thank you".
2. It keeps the largest group of the remaining pages that link to each other (a link either way joins two pages). Scanned pages that never link to each other are not a set.
3. When that set has **at least 3 pages**, it looks for three ways to find a page:
   - a **navigation block** the pages share: 3 or more links to the same pages of the site on at least half of the set's pages (and on at least two), anywhere on the page, so a menu without a `<nav>` element counts too;
   - a **search**: a search landmark (`role="search"` or `<search>`), a search field (`type="search"`, or a field named or labelled search), a link or button named "Search" (which may open a search dialog), or a link to a search page;
   - a link to a **site map, A–Z or site index**, by its name ("Site map", "A–Z", "A to Z", "Site index") or address (`/sitemap`, `/a-z`; not an XML sitemap for crawlers).
4. When the set has none of them, it asks **one question for the site**, on the set's page closest to the site root (on a tie, the first page scanned).

Scanning fewer than 3 linked pages of one site never fires this rule: one or two pages can't show how a site is navigated. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

People find pages in different ways. A screen reader user may search rather than listen through a menu; a person with a cognitive disability may rely on a site map to see how the site is organised; a person with low vision may find a short menu faster than scanning pages for links. When following a chain of links is the only way, people who can't use that way, or find it slow, have no other.

## Tier

`needs-review`. [Understanding 2.4.5 Multiple Ways](https://www.w3.org/WAI/WCAG22/Understanding/multiple-ways.html) counts several techniques as ways, and some can't be told apart from ordinary links: links between related pages (G125), a table of contents (G64), or a home page that links to every page (G185). A small set where every page links to every other page needs no second way. The question is: "The 3 scanned pages of this site link to each other, but show no shared navigation menu, search or site map. Can each page of the site be found in at least two ways (for example a menu and a search, or links between related pages and a site map)?" Answer no when a page can be reached only by following one route.

## Evidence

`evidence.data` lists the `pages` of the set (at most 50), what the pass `lookedFor` (the three ways above), the `sharedLinks` it did find (fewer than 3), the `minPages` threshold, and, when some pages were left out as steps in a process, the `processPages` with the reason for each.

## How to fix

Give every page at least two ways to be found. The usual pair is a navigation menu repeated on every page, plus a search or a link to a site map:

```html
<header>
  <nav aria-label="Main">
    <ul>
      <li><a href="index.html">Help centre</a></li>
      <li><a href="delivery.html">Delivery</a></li>
      <li><a href="returns.html">Returns</a></li>
      <li><a href="sitemap.html">Site map</a></li>
    </ul>
  </nav>
</header>
```

Pages that are a step in a process (a checkout, a multi-step form) don't need a second way: people reach them by completing the step before.

## Examples

- Barrier (a set of three pages; the question is on the home page): [`fixtures/site/wcag/2-4-5-multiple-ways/index.html`](../../../fixtures/site/wcag/2-4-5-multiple-ways/index.html), [`delivery.html`](../../../fixtures/site/wcag/2-4-5-multiple-ways/delivery.html) and [`returns.html`](../../../fixtures/site/wcag/2-4-5-multiple-ways/returns.html)
- Correct pattern: [`fixtures/site/wcag/2-4-5-multiple-ways-ok/index.html`](../../../fixtures/site/wcag/2-4-5-multiple-ways-ok/index.html), a navigation menu and a site map link on every page
- Exempt: [`fixtures/site/wcag/3-3-4-error-prevention-ok/`](../../../fixtures/site/wcag/3-3-4-error-prevention-ok/checkout.html), a checkout, review and confirmation that are steps in a process
