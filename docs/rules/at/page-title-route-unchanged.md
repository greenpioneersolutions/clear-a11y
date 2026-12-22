---
id: at/page-title-route-unchanged
title: Title stays the same when a single-page app changes route
engine: runner
wcag: [2.4.2]
tier: likely
---

# Title stays the same when a single-page app changes route

**Rule:** `at/page-title-route-unchanged` · **WCAG:** 2.4.2 · **Tier:** `likely` · **Engine:** `runner` (a step of the site pass, on a fresh page load; it runs when engine-at runs)

## What it catches

A single-page app whose links change the address and the view without loading a new document, but never change the title:

```js
nav.addEventListener('click', (event) => {
  event.preventDefault();
  history.pushState(null, '', link.href);
  render(link.pathname); // new heading and content...
  // ...but document.title is never set
});
```

On a fresh load of each page (default state, first viewport only, since titles don't depend on the screen size), the runner clicks up to five same-origin links that point at another route: another path, or another hash route such as `#/orders`. Links to the same page with only another query string or fragment are skipped. A click listener on `window`, which runs after the page's own handlers, cancels every click the page's script didn't take, so plain links never load a new page. The first link the page's script does take (a client-side router calls `preventDefault()`) is followed. The rule reports when, within 1.5 seconds:

- the address changed to another route,
- no new document was loaded,
- the main heading changed (the first `<h1>` in `<main>`, else the first `<h1>`), so this is another view and not a filter or a tab,
- and the title is the same as before.

Only pages with a `<script>` and at least one link to another route get the extra page load. When the same stale title shows up on several pages of a scan, the findings become one, on the first page, listing every page (`evidence.data.pages`): one router causes it, so one fix solves it. Those pages then get no [`at/page-title-duplicate`](page-title-duplicate.md) question for the same title.

**In Playwright tests**, the [`@clear-a11y/playwright`](../../playwright.md#page-titles-across-a-test) fixture records the title of each view the test goes through (after each scan, and on each navigation with `autoScan: 'navigation'`) and reports the same rule when a view reached without a new document, at another route and with another main heading, kept the previous view's title. It reads the title again for up to 1.5 seconds first. There the finding has no `link` (the test may get to the route by other means) and its message starts "Going to".

The rule id is under `at/`, with the other page-title rules, but the finding's `engine` is `runner`: the runner's site pass produces it, not engine-at. It runs only when engine-at is part of the scan (`--engines at`).

## Who it affects

The title is what screen readers announce when a page changes, and what browser tabs, history and bookmarks show. When it stays the same, screen reader users have no sign that they reached the new page, history lists every view under the first view's name, and people with several tabs open can't tell them apart.

## Tier

`likely`. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes the page's topic or purpose, and failure [F25](https://www.w3.org/WAI/WCAG22/Techniques/failures/F25) covers a title that doesn't identify the page. A view with another address and another main heading is another page to its users, and a title that still names the previous one doesn't identify it. It stays `likely`, not `violation`: an app that sets the title later than 1.5 seconds after the route change (after a slow data request, for example) would also be reported.

## Evidence

`evidence.data` has the `title`, the addresses before and after (`from`, `to`), the `link` followed (when the route step clicked one), and the headings before and after (`headingBefore`, `headingAfter`).

## How to fix

Set the title on every route change, from the new view's heading plus the site name:

```js
// React 19: render <title> in the route's component
<title>Account settings – Northwind Shop</title>

// React Router (older React): in the route's component
useEffect(() => {
  document.title = 'Account settings – Northwind Shop';
}, []);

// Next.js (App Router): app/settings/page.tsx
export const metadata = { title: 'Account settings' }; // with title.template in the root layout

// Angular: a title on each route (or the Title service)
{ path: 'settings', component: SettingsComponent, title: 'Account settings – Northwind Shop' }

// Vue Router
router.afterEach((to) => {
  document.title = `${to.meta.title} – Northwind Shop`;
});
```

Moving focus to the new view's heading, or announcing the change, helps screen reader users too, but it doesn't replace the title.

A repo scan finds routes that set no title before they are deployed: [`repo/page-title/route-title-missing`](../repo/page-title.md) reads Next.js, React Router, Angular and Vue Router routes in source.

## Examples

- Barrier: [`fixtures/site/at/page-title-route-unchanged.html`](../../../fixtures/site/at/page-title-route-unchanged.html)
- Barrier, one app at two routes (logged once, on the first page): [`fixtures/site/at/page-title-route-unchanged-pages/account.html`](../../../fixtures/site/at/page-title-route-unchanged-pages/account.html) and [`orders.html`](../../../fixtures/site/at/page-title-route-unchanged-pages/orders.html)
- Correct pattern: [`fixtures/site/at/page-title-route-unchanged-ok.html`](../../../fixtures/site/at/page-title-route-unchanged-ok.html), the same app setting the title on each route
