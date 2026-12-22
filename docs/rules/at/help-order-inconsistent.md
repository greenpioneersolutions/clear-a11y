---
id: at/help-order-inconsistent
title: Help is in a different place on different pages
engine: runner
wcag: [3.2.6]
tier: likely
---

# Help is in a different place on different pages

**Rule:** `at/help-order-inconsistent` · **WCAG:** 3.2.6 · **Tier:** `likely` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A help mechanism that repeats on several pages of one scan, but is in a different place relative to the rest of the page on some of them:

```html
<!-- index.html: help in the header, before the main content -->
<header><a id="help-link" href="#help">Help and contact</a></header>
<main>…</main>

<!-- products.html: the same link, moved to the footer -->
<main>…</main>
<footer><a id="help-link" href="#help">Help and contact</a></footer>
```

The runner reads every link and button once per page (default state, first viewport). Help mechanisms are the ones [Understanding 3.2.6](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html) lists, found by their name or address:

- contact details: phone (`tel:`) and email (`mailto:`) links;
- contact mechanisms and self-help: links and buttons whose name has the words help, contact, support, FAQ, frequently asked, chat, customer service or get in touch, or whose address is a help, contact, support or FAQ page (`/help`, `/contact-us`, `/faq`).

Only English words are recognised so far, and phone numbers written as plain text are not. Only help in the repeated parts of a page counts: on a page with a `<main>` landmark, help before or after it; on a page without one, help inside a header, nav, footer or aside. A "contact us" link in an article is about that article.

After the last page, the help mechanisms two pages share are compared, by address (or by name, for buttons):

- **Different part of the page:** a mechanism that is only before the main content on one page and only after it on the other moved.
- **Different order:** mechanisms that appear once on each page, in the same part, must keep their relative order (Contact, then FAQ, then Chat).

Help added or left out on a page is allowed, as is help repeated in both the header and the footer. Pages are grouped by what they agree on, the largest group is the reference (on a tie, the group of the earliest page in scan order), and the finding goes on each other page, on the help mechanism that moved.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

People who need help, often people with cognitive or learning disabilities and older people, look for it where they found it before. If the help link is at the top of one page and at the bottom of the next, they may not find it at all.

## Tier

`likely`. The place is measured, but [Understanding 3.2.6 Consistent Help](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html) allows a change the user starts, and a link that matches a help word may not be a help mechanism ("Contact lenses"). A person confirms it. The rule is never a `violation`.

## Evidence

`evidence.data` has the `help` mechanism's name, the kind of `difference` (`region` or `order`), where it is on this page and on the reference page (`where`, `referenceWhere`: `before-main`, `after-main`, or `page` on a page without a main landmark), the shared help mechanisms in each page's order (`order`, `referenceOrder`), the `referencePage` and how many pages agree with it (`pagesAgreeing`).

## How to fix

Put help in the same place on every page, from one shared header or footer component, and keep the help mechanisms in the same order:

```html
<header>
  <nav id="site-nav" aria-label="Main">…</nav>
  <p><a id="help-link" href="#help">Help and contact</a></p>
</header>
```

## Examples

- Barrier (a set of two pages; the finding is on the products page): [`fixtures/site/wcag/3-2-6-consistent-help/products.html`](../../../fixtures/site/wcag/3-2-6-consistent-help/products.html) and [`index.html`](../../../fixtures/site/wcag/3-2-6-consistent-help/index.html)
- Correct pattern: [`fixtures/site/wcag/3-2-6-consistent-help-ok/index.html`](../../../fixtures/site/wcag/3-2-6-consistent-help-ok/index.html), the help link in the header on every page
