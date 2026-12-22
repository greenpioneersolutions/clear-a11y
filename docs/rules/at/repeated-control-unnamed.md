---
id: at/repeated-control-unnamed
title: A control repeated across pages has no name on any of them
engine: runner
wcag: [3.2.4]
tier: needs-review
---

# A control repeated across pages has no name on any of them

**Rule:** `at/repeated-control-unnamed` · **WCAG:** 3.2.4 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A link or button that appears on several pages of one scan, and has no accessible name on any of them, so nothing identifies it:

```html
<!-- On every page of the site -->
<a id="basket-link" href="basket.html">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</a>
```

The runner reads every link and button once per page (default state, first viewport) and, after the last page, groups them by the image they show (an `<img>`, `<input type="image">` or SVG `<use>` reference, for controls with no text of their own), else by where they go (as [`at/identification-inconsistent`](identification-inconsistent.md) compares destinations). A group is reported when it is on at least two pages, and none of its controls that are shown (laid out and not `visibility: hidden`) has a name on any page. Unlike the other consistency rules, controls anywhere on the page count, in the main content too.

This is how the W3C [Before and After Demonstration](https://www.w3.org/WAI/demos/bad/before/home.html) fails 3.2.4 on all four of its "before" pages: its menu is four image links (`nav_home.gif`, `nav_news.gif`…) with no `alt` text, and W3C's report calls it "components that have the same functionality within a set of Web pages are not identified at all".

The rule asks **one question per page**, on the first such control, and lists them all in its evidence. [`static/link-name`](../static/link-name.md) and [`static/image-alt`](../static/image-alt.md) report each unnamed control on its own page as a `violation`; this rule adds that the same control is unidentified across the site.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

Screen readers announce such a control as just "link", or read out the image's file name, and voice control users have no name to say. Because the same control repeats on every page, people meet the problem everywhere on the site, and can't learn what it does.

## Tier

`needs-review`. [Understanding 3.2.4 Consistent Identification](https://www.w3.org/WAI/WCAG22/Understanding/consistent-identification.html) is about components with the same function, and whether the repeated controls do the same thing on every page is a judgment. The question is: "A link or button ("basket.html") repeats on 2 scanned pages with no accessible name on any of them. Does it do the same thing on every page it is on?" If it does, it needs one name that says so, the same on every page.

## Evidence

`evidence.data.components` lists the controls on this page (at most 50), each with its `selector`, its `icon` or `destination`, and the `pages` it was found on.

## How to fix

Give the control a name that says what it does, and use the same name on every page: `alt` text on an image link, visible text, or an `aria-label` on an icon-only link or button:

```html
<a id="basket-link" class="basket" href="basket.html" aria-label="Basket">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
    <path d="M3 4h3l3 11h10l2-8H7" fill="none" stroke="currentColor" stroke-width="2" />
  </svg>
</a>
```

## Examples

- Barrier (a set of two pages; a question on each): [`fixtures/site/at/repeated-control-unnamed/index.html`](../../../fixtures/site/at/repeated-control-unnamed/index.html) and [`news.html`](../../../fixtures/site/at/repeated-control-unnamed/news.html)
- Correct pattern: [`fixtures/site/at/repeated-control-unnamed-ok/index.html`](../../../fixtures/site/at/repeated-control-unnamed-ok/index.html), the basket link named "Basket" on every page
