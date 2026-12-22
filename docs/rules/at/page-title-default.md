---
id: at/page-title-default
title: Page title is a default or placeholder
engine: engine-at
wcag: [2.4.2]
tier: likely
---

# Page title is a default or placeholder

**Rule:** `at/page-title-default` · **WCAG:** 2.4.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A page that has a title, but not one that says what the page is:

```html
<title>React App</title>
...
<h1>Order history</h1>
```

axe-core passes this page: the title exists and isn't empty. The rule reports the title when, after lower-casing and collapsing spaces, the whole title is one of these:

- **A starter template's default:** "React App", "Vite App", "Vite + React" (and every other "Vite + …" template), "Create Next App", "New Remix App", "Ionic App", "Gatsby Default Starter", "Hello World!".
- **An editor placeholder or a loading title:** "Untitled", "Untitled Document", "Untitled-1", "Document", "New Page", "Page title", "Title", "Insert title here", "Loading…".
- **A web address or a file name:** `https://shop.example/orders`, `localhost:3000`, `index.html`, `page.php`.
- **A template value that was never filled in**, anywhere in the title: `{{title}}`, `{% block title %}`, `<%= title %>`, `${title}`, `%PUBLIC_URL%`, `[object Object]`, or a part that is `undefined`, `null` or `NaN` ("undefined | Northwind").

Whole titles are matched, so real titles that contain these words pass: "Document management software", "Untitled Goose Game", "Building a Vite app with React". A missing or empty title is [`static/document-title`](../static/document-title.md)'s to report. The rule reads the title once per page, in the default state.

## Who it affects

Screen readers announce the title first when a page opens, and it is the text in the browser tab, the history list and bookmarks. When every page of an app is "React App", screen reader users don't hear where they are, people with many tabs open can't find the one they want, and people with memory or attention difficulties lose their place.

## Tier

`likely`. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes the page's topic or purpose, and failure [F25](https://www.w3.org/WAI/WCAG22/Techniques/failures/F25) names exactly this: a title that doesn't identify the page, such as "Untitled document" or a title an authoring tool put in. A starter template's title can't describe the page it ends up on, so the evidence is strong. It stays `likely` rather than `violation` until reviewer verdicts (#117) show the list has no false alarms in real use: a product can be named "Hello World", and a page can be a file listing titled with a file name.

## Evidence

`evidence.data` has the title, the kind of problem (`framework-default`, `placeholder`, `url`, `file-name` or `template-token`), the part that matched, and the page's first `<h1>` when it has one. The finding's fix suggests a title built from that heading.

## How to fix

Give every page its own title: what is on the page first, then the site name.

```html
<title>Order history – Northwind</title>
```

In a single-page app, set the title on every route, not only in `index.html`:

```js
// React
useEffect(() => {
  document.title = 'Order history – Northwind';
}, []);

// Next.js (App Router): app/orders/page.tsx
export const metadata = { title: 'Order history – Northwind' };

// Angular: in the route definition
{ path: 'orders', component: OrdersComponent, title: 'Order history – Northwind' }

// Vue Router
router.afterEach((to) => {
  document.title = `${to.meta.title} – Northwind`;
});
```

## Examples

- Barrier, framework default: [`fixtures/site/at/page-title-default.html`](../../../fixtures/site/at/page-title-default.html)
- Barrier, unfilled template value: [`fixtures/site/at/page-title-default-token.html`](../../../fixtures/site/at/page-title-default-token.html)
- Correct pattern: [`fixtures/site/at/page-title-default-ok.html`](../../../fixtures/site/at/page-title-default-ok.html)
