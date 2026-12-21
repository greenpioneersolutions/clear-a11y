---
axe: document-title
title: Page without a title
wcag: [2.4.2]
---

# Page without a title

**Rule:** `static/document-title` · **WCAG:** 2.4.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `document-title`)

## What it catches

A page with no `<title>` element, or with a `<title>` that is empty or only spaces. The title is the page's name: browsers show it in the tab, in bookmarks and in the history, and screen readers announce it first when the page opens.

Only the top-level page is checked, not the pages inside its frames. The usual causes are templates and pages built outside the main layout (error pages, prototypes, generated reports), and single-page apps whose `index.html` has an empty `<title>` that is meant to be filled in by script.

axe only checks that a title exists. It can't tell whether the title describes the page, or whether every page of a site has the same title ("Home", or just the company name), so a person needs to check that. engine-at catches some of these on its own: a framework default or placeholder title ([`at/page-title-default`](../at/page-title-default.md)), a second `<title>` that fits the page better than the first ([`at/page-title-multiple`](../at/page-title-multiple.md)), and an inner page titled with only the site name ([`at/page-title-site-name-only`](../at/page-title-site-name-only.md)). When a scan covers several pages, the runner also compares them: different pages that share one title ([`at/page-title-duplicate`](../at/page-title-duplicate.md)), single-page app routes that change the address and the heading but keep the old title ([`at/page-title-route-unchanged`](../at/page-title-route-unchanged.md)), and titles that share no words with the links that lead to their page ([`at/page-title-unlike-links`](../at/page-title-unlike-links.md)). Title findings on a page that other scanned pages link to carry those link texts as evidence, with a title suggested from them. A title question that several pages share is asked once for all of them. axe itself sees only the title the page has at the moment of the scan.

## Who it affects

Screen reader users hear the title first, and use it to confirm they reached the page they wanted and to tell open tabs and windows apart. Everyone with several tabs open relies on it, and so do people with memory or attention difficulties who use the tab to remember where they are. Bookmarks, browser history and search results show it too.

## How to fix

Add a `<title>` inside `<head>` that says what this page is, followed by the name of the site. Put the specific part first, so it still makes sense when a narrow tab cuts the end off. The page's main heading is usually the right start: a page headed "Your orders" on the Trail Shop site becomes "Your orders | Trail Shop".

```html
<head>
  <title>Your orders | Trail Shop</title>
</head>
```

Also:

- **Give each page its own title.** Pages that share a template still need different titles.
- **Include what changed** when a page shows a new state: "Search results for jackets (12) | Trail Shop", "Step 2 of 4: Delivery | Trail Shop", or "Error: Payment | Trail Shop" after a form fails.
- **Keep it short.** The first few words carry the meaning.

**React:** React 19 and later let any component render a `<title>`, and put it in the `<head>` for you:

```jsx
function OrdersPage() {
  return (
    <main>
      <title>Your orders | Trail Shop</title>
      <h1>Your orders</h1>
    </main>
  );
}
```

In the Next.js App Router, export `metadata` (or `generateMetadata`) with a `title` from each page instead; a `title.template` in the root layout adds the site name:

```tsx
// app/layout.tsx
export const metadata = { title: { template: '%s | Trail Shop', default: 'Trail Shop' } };

// app/orders/page.tsx
export const metadata = { title: 'Your orders' };
```

In older versions of React (with React Router, for example), set `document.title` in an effect in each route's component:

```jsx
useEffect(() => {
  document.title = 'Your orders | Trail Shop';
}, []);
```

**Angular:** give each route a `title`; the router sets it on every navigation. For titles that depend on data, call the `Title` service:

```ts
const routes: Routes = [{ path: 'orders', component: OrdersComponent, title: 'Your orders | Trail Shop' }];

// or, in the component:
constructor(private title: Title) {}
ngOnInit() {
  this.title.setTitle(`Order ${this.order.id} | Trail Shop`);
}
```

**Vue:** set the title when the route changes, for example from a title you keep in each route's `meta`:

```js
router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} | Trail Shop` : 'Trail Shop';
});
```

In Nuxt, call `useHead({ title: 'Your orders' })` in the page, and set `titleTemplate: '%s | Trail Shop'` once to add the site name.

## Correct pattern

A page with a title that names the page first and the site second.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Your orders | Trail Shop</title>
  </head>
  <body>
    <main>
      <h1>Your orders</h1>
      <ul>
        <li>Order 1042: trail shoes, delivered 3 October</li>
        <li>Order 1017: rain jacket, delivered 12 September</li>
      </ul>
    </main>
  </body>
</html>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/orders --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/document-title` no longer fires on the page. Then look at the tab: does the title tell you which page this is without opening it?

## Examples

- Barrier: [`fixtures/site/wcag/2-4-2-page-titled.html`](../../../fixtures/site/wcag/2-4-2-page-titled.html) (an order history page with no `<title>`)
- Correct pattern: [`fixtures/site/static/document-title-ok.html`](../../../fixtures/site/static/document-title-ok.html) (the code above)

## Further reading

- [axe-core rule `document-title` on Deque University](https://dequeuniversity.com/rules/axe/4.14/document-title)
- [Understanding SC 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) (W3C)
