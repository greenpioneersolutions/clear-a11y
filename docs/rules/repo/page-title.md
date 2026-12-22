---
title: Route titles in source (2.4.2)
engine: repo-eslint
wcag: [2.4.2]
---

# Route titles in source (2.4.2)

**Rules:** `repo/page-title/route-title-missing` (`needs-review`), `repo/page-title/default-title` (`likely`) · **WCAG:** 2.4.2 · **Engine:** `repo-eslint` (route titles: repo scans of Next.js, React Router, Angular, Vue Router, Nuxt, SvelteKit, Remix and TanStack Router apps; default titles: every repo with an HTML template)

## What it catches

Routes that nothing in source gives a page title. In a single-page app the browser loads one document and the router swaps the views, so every route has to set the title itself. A route that doesn't keeps the previous page's title, or the app's default one. The rule reads your routes and reports each one, at its exact file and line, when it can't find a title for it:

- **Next.js App Router**: a `page.tsx` with no `metadata` or `generateMetadata` export and no `<title>`, when no `layout.tsx` (or legacy `head.tsx`) above it, up to the `app` folder, sets one either.
- **Next.js Pages Router**: a page in `pages/` with no `<title>` (in `next/head`'s `<Head>`), when `_app` and `_document` set none either. API routes, `_app`, `_document` and `_error` are not pages. A `next.config` that sets `pageExtensions` turns this part off, since other files in `pages/` are then not pages.
- **React Router**: a route in `createBrowserRouter([...])`, `useRoutes([...])` or a `<Route>` element whose component sets no title, with no `handle` on the route and no parent route whose component sets one.
- **Angular**: a route with a `component` or `loadComponent` and no `title`, when no parent route has a `title` (the default `TitleStrategy` uses the nearest one) and the component doesn't call `Title.setTitle`.
- **Vue Router**: a route whose component sets no title, with no `meta.title` that something applies. A route with `meta.title` is reported too when nothing in the app copies `meta.title` into `document.title`: Vue Router stores `meta` but never sets the title itself.
- **Nuxt**: a page in `pages/` (or Nuxt 4's `app/pages/`) with no `useHead`, `useSeoMeta` or `<Title>`, when no parent page (`pages/users.vue` around `pages/users/[id].vue`), its layout (`layouts/default.vue`, or the one `definePageMeta({ layout })` names), `app.vue` or `app.head.title` in `nuxt.config` sets one either. Components and composables count without an import, as Nuxt auto-imports them from `components/`, `composables/` and `utils/`. A title kept in `definePageMeta({ title })` is reported when nothing reads `route.meta.title` into the title. A config that names an SEO module (`@nuxtjs/seo`) turns this part off, since the module titles every page.
- **SvelteKit**: a `+page.svelte` in `src/routes/` with no `<title>` in `<svelte:head>`, when no `+layout.svelte` above it, no component either imports (`$lib/` included), `src/app.html` and no server hook sets one.
- **React Router framework mode and Remix**: a route module with a default export (resource routes have none) that exports no `meta` and renders no `<title>`, when no parent route module and `app/root.tsx` set one either. Routes come from `app/routes.ts` (`route()`, `index()`, `layout()`, `prefix()` and `...(await flatRoutes())`) or, without it, from the flat-routes folder `app/routes/` (`concerts.$city.tsx` inside `concerts.tsx`, `_auth.login.tsx` inside the pathless `_auth.tsx`, folders with a `route.tsx`).
- **TanStack Router**: a file route (`createFileRoute('/cart')`) or code-based route (`createRoute({ getParentRoute, path })`) with no title in its `head` and a component that sets none, when no parent route and the root route (`createRootRoute`) set one either. Pathless layout routes (`/_auth`) are not pages; a lazy companion (`cart.lazy.tsx`) counts as part of its route.

The message says why: for example `Route "/catalog" (vue-router) has no page title: it sets meta.title, but no router hook or component copies meta.title into document.title.`

### Default titles in HTML templates

`repo/page-title/default-title` reports an HTML template that still has the title its starter template or editor wrote, in an app where no code sets another title. Every page of such an app shows that title. It reads each package's `index.html`, `public/index.html` and `src/index.html`, and whole HTML documents in the source folders. It knows these titles:

- `create-vite`: `Vite App`, and `Vite + React`, `Vite + Vue + TS` and the other `Vite + <library>` titles;
- Create React App: `React App`; html-webpack-plugin: `Webpack App`; the Ionic starter: `Ionic App`;
- editor boilerplate: `Document` (the HTML snippet in VS Code and other editors), `Untitled`, `Untitled Document`, `Insert title here` and `Page title`;
- the Angular CLI: the project's name from `angular.json` in PascalCase, the way `ng new my-app` writes `<title>MyApp</title>`. Only names with a hyphen or underscore count, so a project named after its product (`shop`, titled `Shop`) isn't taken for a default.

The rule stays quiet when any script in the same package sets a title (any of the signals below, such as `document.title = …` or `useHead`), when the title is written with template code (`<%= htmlWebpackPlugin.options.title %>`, `%VITE_APP_TITLE%`, `{{ title }}`), and for HTML fragments. The message names the title and where it comes from: `<title> is "Vite + Vue + TS", the default title of the Vite template, and no code in this app sets another title.`

## How it's detected

A layout or a shared hook often sets titles for many routes, so before it reports a route the rule looks everywhere such code could be. A route has a title when any of these sets one:

- the route itself: Angular's `title`, React Router's `handle` (or a `title` key), Angular's `data.title` (some app code may read it), a Vue Router `meta.title` or Nuxt `definePageMeta` title that something applies, or a TanStack Router `head` title;
- the route's component, or any file it imports, however deep (relative imports, the `@/` and `~/` aliases, SvelteKit's `$lib/`, and Nuxt's auto-imported components and composables);
- a parent route's component, or a layout around the page (Next.js and SvelteKit layouts up the folders, Nuxt's layout, a parent page or route module);
- the router file itself, the files it imports other than the routes' components, and the files that import it (`main.tsx` rendering `<App />`), up to two levels;
- app-wide code: an Angular `TitleStrategy` subclass, a Vue Router `beforeEach` or `afterEach` hook that sets the title, a Nuxt `nuxtApp.hook()` or TanStack `router.subscribe()` callback that sets it, code that sets the title from a route's `meta.title`, `handle.title` or `data.title` (`document.title = route.meta.title`), and the app shell: Nuxt's `app.vue` and `nuxt.config` `app.head.title`, SvelteKit's `src/app.html`, React Router's `root.tsx`, TanStack Router's root route.

These count as setting a title, read from the parsed code (comments and strings never count):

- an assignment to `document.title`;
- a `<title>` element (React 19, `next/head`, react-helmet), or a `<Title>`, `<DocumentTitle>` or `<PageTitle>` component;
- a `title`, `pageTitle`, `defaultTitle` or `titleTemplate` prop on a head, SEO or layout component (a name with `Head`, `Helmet`, `Seo`, `Meta`, `Layout`, `Page`, `Document`, `Shell` or `Screen` in it, such as `<Helmet title>`, `<NextSeo title>` or `<PageLayout title>`), but not on `<Card title>`;
- a call to a title hook or setter: `useTitle`, `useDocumentTitle`, `usePageTitle`, `Title.setTitle`, `setPageTitle`, and the head calls `useHead`, `useSeoMeta` and `useMeta`;
- Next.js `metadata` with a `title` (or a value the rule can't read, such as an imported object), and `generateMetadata`;
- an exported `meta` or `head` function (React Router framework mode and Remix route modules);
- a TanStack Router `head` (or older `meta`) option with a `title`;
- in a Svelte component: a `<title>`, a component or `{@html}` inside `<svelte:head>`, or a title prop on a head-like component (`<Seo title="…">`, `<MetaTags {title}>`), read from the markup by hand, and any of the signals above in its `<script>` blocks;
- in a Vue template: a title prop on a head-like component (`<PageLayout title="Orders">`, `<seo-head :title="t">`);
- an Angular `TitleStrategy` subclass.

When the rule can't tell, it stays quiet: a route whose component comes from a package or a variable, a file that doesn't parse, or a component that isn't defined in the repo. The list errs on the side of "this sets a title": a state setter called `setTitle` also counts.

The rule reads source files as text and parses them with the same parsers as the lint layer. It never runs repo code, and it uses the same folders and limits (`repo.include`, `repo.exclude`, `repo.maxFiles`, `repo.maxFileBytes`).

## Who it affects

The title is the first thing a screen reader announces when a page loads or a single-page app changes route, and it names the page in browser tabs, history, bookmarks and the window switcher. When a route keeps another page's title, screen reader users can't tell that they reached a new page, and anyone with several tabs open can't tell them apart.

## Tier

`repo/page-title/default-title` is `likely`: the title is in the template as written and nothing in the app's code replaces it, but a server or a build step the scan can't see could still rewrite it.

`repo/page-title/route-title-missing` is `needs-review`, always. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes each page's topic or purpose, and failure [F25](https://www.w3.org/WAI/WCAG22/Techniques/failures/F25) covers a title that doesn't identify the page. Source can show that no code the rule could follow sets a title, but a title can still come from somewhere it can't see: a component from a package, a title set from server data, or a framework feature it doesn't know. So each finding asks whether the route, opened in a browser, shows a title that names the page.

To check a running app, scan its pages: [`at/page-title-route-unchanged`](../at/page-title-route-unchanged.md) clicks through the routes and reports a title that stays the same, and [`at/page-title-duplicate`](../at/page-title-duplicate.md) finds pages that share one.

## Evidence

`source` has the file, line and column of the route (the route object or `<Route>` element, or a Next.js page's default export) and its component. `evidence.html` holds the route as written, and `evidence.data` the `route` path, the `framework` (`next-app`, `next-pages`, `react-router`, `angular`, `vue-router`, `nuxt`, `sveltekit`, `react-router-framework` or `tanstack-router`) and the `reason` (`none`, or `stored-not-applied` for a Vue Router `meta.title` or a Nuxt `definePageMeta` title nothing applies). Nuxt pages, Svelte pages and route modules are reported at their default export, else at line 1 of the file; TanStack routes at their `createFileRoute` or `createRoute` call.

For `default-title`, `source` is the `<title>` line of the template, `evidence.html` holds that line, and `evidence.data` has the `title` and the `template` it comes from (for example `the Vite template`).

## How to fix

Give every route a title that names the page, ideally the page's main heading plus the site name. Each finding's `fix` is written for its framework:

```tsx
// Next.js App Router: app/orders/page.tsx
export const metadata = { title: 'Orders' };
// with a template in app/layout.tsx: metadata = { title: { template: '%s | Shop', default: 'Shop' } }

// Next.js Pages Router: pages/help.tsx
import Head from 'next/head';
<Head>
  <title>Help | Shop</title>
</Head>;

// React Router (React 19): render <title> in the route's component
<title>Cart | Shop</title>;
```

```vue
<!-- Nuxt: pages/orders.vue -->
<script setup lang="ts">
useHead({ title: 'Orders' }); // with useHead({ titleTemplate: '%s | Shop' }) in app.vue
</script>
```

```svelte
<!-- SvelteKit: src/routes/orders/+page.svelte -->
<svelte:head>
  <title>Orders | Shop</title>
</svelte:head>
```

```ts
// React Router framework mode and Remix: app/routes/orders.tsx
export const meta = () => [{ title: 'Orders | Shop' }];

// TanStack Router: src/routes/orders.tsx, with <HeadContent /> in the root route
export const Route = createFileRoute('/orders')({
  head: () => ({ meta: [{ title: 'Orders | Shop' }] }),
  component: Orders,
});
```

```ts
// Angular: a title on each route; the default TitleStrategy sets it on every navigation
{ path: 'orders', component: OrdersComponent, title: 'Orders | Shop' }

// Vue Router: a title in meta, applied on every navigation
{ path: '/catalog', component: CatalogView, meta: { title: 'Catalog' } }
router.afterEach((to) => {
  document.title = to.meta.title ? `${String(to.meta.title)} | Shop` : 'Shop';
});
```

For a default title, write the app's own title in the template, and set each route's title as above:

```html
<!-- index.html: before -->
<title>Vite + React + TS</title>
<!-- after -->
<title>Orders | Shop</title>
```

## Limitations

- Nuxt's `srcDir` and `dir.pages` options, SvelteKit's `kit.files.routes`, React Router's `appDirectory` and TanStack Router's virtual file routes are not read: the check looks in the default folders.
- Svelte components are read without the Svelte compiler: the markup is scanned for `<svelte:head>` and head-like components by hand, and `<script>` blocks are parsed as TypeScript.
- Imports through tsconfig `paths` other than `@/` and `~/`, and package `exports`, are not followed: a title set there is not seen, so the rule stays quiet only if something else it can see sets one.
- The rule doesn't check the title's text. A route whose title doesn't describe it is the runtime rules' job.
- `default-title` knows the titles listed above only. A template titled with the app's working name (`my-shop-frontend`) isn't reported.

## Examples

- Barrier: [`fixtures/repos/route-titles-sample/apps/next-shop/app/orders/page.tsx`](../../../fixtures/repos/route-titles-sample/apps/next-shop/app/orders/page.tsx) (an App Router page with no metadata under a root layout with no title), next to pages titled by their own metadata, `generateMetadata`, a layout and an imported component
- Barrier: [`fixtures/repos/route-titles-sample/apps/next-shop/pages/legacy/help.tsx`](../../../fixtures/repos/route-titles-sample/apps/next-shop/pages/legacy/help.tsx) (a Pages Router page with no `<Head><title>`), with its correct pattern [`contact.tsx`](../../../fixtures/repos/route-titles-sample/apps/next-shop/pages/legacy/contact.tsx)
- Barrier: [`fixtures/repos/route-titles-sample/apps/react-shop/src/router.tsx`](../../../fixtures/repos/route-titles-sample/apps/react-shop/src/router.tsx) (the `/cart` route), with its correct pattern [`routerOk.tsx`](../../../fixtures/repos/route-titles-sample/apps/react-shop/src/routerOk.tsx), whose root layout copies each route's `handle.title` into `document.title`
- Barrier: [`fixtures/repos/route-titles-sample/apps/vue-shop/src/router/index.ts`](../../../fixtures/repos/route-titles-sample/apps/vue-shop/src/router/index.ts) (`/catalog` with a `meta.title` nothing applies, and `/about` with no title), with the correct pattern [`apps/vue-admin/src/router.ts`](../../../fixtures/repos/route-titles-sample/apps/vue-admin/src/router.ts), which applies `meta.title` in `router.afterEach`
- Barrier: [`fixtures/repos/route-titles-sample/apps/angular-shop/src/app/app.routes.ts`](../../../fixtures/repos/route-titles-sample/apps/angular-shop/src/app/app.routes.ts) (the `orders` route), with the correct pattern [`admin/admin.routes.ts`](../../../fixtures/repos/route-titles-sample/apps/angular-shop/src/app/admin/admin.routes.ts)
- Barriers: [`fixtures/repos/route-titles-sample/apps/nuxt-shop/pages/orders.vue`](../../../fixtures/repos/route-titles-sample/apps/nuxt-shop/pages/orders.vue) (no title anywhere) and [`catalog.vue`](../../../fixtures/repos/route-titles-sample/apps/nuxt-shop/pages/catalog.vue) (a `definePageMeta` title nothing applies), with correct patterns titled by `useHead`, a parent page and an auto-imported component ([`help.vue`](../../../fixtures/repos/route-titles-sample/apps/nuxt-shop/pages/help.vue))
- Barrier: [`fixtures/repos/route-titles-sample/apps/svelte-shop/src/routes/cart/+page.svelte`](../../../fixtures/repos/route-titles-sample/apps/svelte-shop/src/routes/cart/+page.svelte), with correct patterns titled by `<svelte:head>` and by an imported `$lib/Seo.svelte`
- Barrier: [`fixtures/repos/route-titles-sample/apps/remix-shop/app/routes/cart.tsx`](../../../fixtures/repos/route-titles-sample/apps/remix-shop/app/routes/cart.tsx) (React Router framework mode), with correct patterns titled by their own `meta` and a parent route's
- Barrier: [`fixtures/repos/route-titles-sample/apps/tanstack-shop/src/routes/cart.tsx`](../../../fixtures/repos/route-titles-sample/apps/tanstack-shop/src/routes/cart.tsx), with correct patterns titled by their own `head` and a parent route's

- Barrier: [`fixtures/repos/i18n-sample/apps/vue-spa/index.html`](../../../fixtures/repos/i18n-sample/apps/vue-spa/index.html) (`Vite + Vue + TS`), with its correct pattern [`apps/vue-spa-ok/index.html`](../../../fixtures/repos/i18n-sample/apps/vue-spa-ok/index.html)
- Barrier: [`fixtures/repos/i18n-sample/apps/react-intl-app/public/index.html`](../../../fixtures/repos/i18n-sample/apps/react-intl-app/public/index.html) (`React App`)

How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md#route-titles-wcag-242).
