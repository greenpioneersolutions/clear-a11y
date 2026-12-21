import type { RouterKind } from './routes.js';

/** Lint rule id of the route-title check; findings use `repo/page-title/route-title-missing`. */
export const ROUTE_TITLE_RULE = 'page-title/route-title-missing';

/**
 * Where the route comes from: the Next.js App or Pages Router, a client-side route table, or a
 * file-based router (Nuxt `pages/`, SvelteKit `src/routes/`, React Router framework mode and Remix
 * route modules, TanStack Router).
 */
export type RouteTitleFramework =
  | 'next-app'
  | 'next-pages'
  | RouterKind
  | 'nuxt'
  | 'sveltekit'
  | 'react-router-framework'
  | 'tanstack-router';

/**
 * Why the route has no title: nothing sets one (`none`), or the route keeps a title for app code
 * to apply and nothing applies it (`stored-not-applied`: Vue Router `meta.title` with no hook, or a
 * Nuxt `definePageMeta({ title })` nothing reads).
 */
export type RouteTitleReason = 'none' | 'stored-not-applied';

const FRAMEWORKS: readonly RouteTitleFramework[] = [
  'next-app',
  'next-pages',
  'react-router',
  'angular',
  'vue-router',
  'nuxt',
  'sveltekit',
  'react-router-framework',
  'tanstack-router',
];

const DETAIL: Record<RouteTitleFramework, string> = {
  'next-app':
    'no metadata, generateMetadata or <title> in the page, in a layout above it or in the components they import',
  'next-pages': 'no <title> in the page, in _app or _document, or in the components they import',
  'react-router':
    "no title in the route, its component, a parent route's component or the components they import",
  angular:
    "no title on the route or a parent route, and neither its component nor the app's router code sets one",
  'vue-router':
    "no meta.title, and neither its component, a parent route's component nor a router hook sets a title",
  nuxt: 'no useHead, useSeoMeta or <Title> in the page, a parent page, its layout, app.vue or nuxt.config, or in the components they use',
  sveltekit:
    'no <title> in <svelte:head> in the page, a +layout.svelte above it or the components they import',
  'react-router-framework':
    'no meta export or <title> in the route module, a parent route module, root or the components they import',
  'tanstack-router':
    "no head title on the route or a parent route, and neither its component nor the root route's sets one",
};

const STORED =
  'it sets meta.title, but no router hook or component copies meta.title into document.title';
const STORED_NUXT =
  'it sets a title in definePageMeta, but nothing copies route.meta.title into the page title';

/** The lint message: `Route "/cart" (react-router) has no page title: <why>.` */
export function routeTitleMessage(
  framework: RouteTitleFramework,
  route: string,
  reason: RouteTitleReason = 'none',
): string {
  // Quotes would break the message's own quoting (routeTitleParts reads it back).
  const safe = route.replace(/"/g, '');
  const why =
    reason === 'stored-not-applied'
      ? framework === 'nuxt'
        ? STORED_NUXT
        : STORED
      : DETAIL[framework];
  return `Route "${safe}" (${framework}) has no page title: ${why}.`;
}

/** Reads the route, framework and reason back out of a `routeTitleMessage`. */
export function routeTitleParts(message: string): {
  route?: string;
  framework?: RouteTitleFramework;
  reason?: RouteTitleReason;
} {
  const prefix = 'Route "';
  if (!message.startsWith(prefix)) return {};
  const end = message.indexOf('" (', prefix.length);
  if (end < 0) return {};
  const close = message.indexOf(')', end + 3);
  if (close < 0) return {};
  const name = message.slice(end + 3, close) as RouteTitleFramework;
  return {
    route: message.slice(prefix.length, end),
    ...(FRAMEWORKS.includes(name) ? { framework: name } : {}),
    reason:
      message.includes(STORED) || message.includes(STORED_NUXT) ? 'stored-not-applied' : 'none',
  };
}

const FIX: Record<RouteTitleFramework, string> = {
  'next-app':
    "Export metadata with a title that names this page, for example export const metadata = { title: 'Orders' }, or generateMetadata for a title built from data. A title template in the root layout (title: { template: '%s | Shop', default: 'Shop' }) adds the site name.",
  'next-pages':
    'Render <Head><title>Orders | Shop</title></Head> (Head from next/head) in this page, or pass the title to a shared layout that renders it.',
  'react-router':
    "Set the title in the route's component, for example render <title>Cart | Shop</title> (React 19) or call a useDocumentTitle hook, or give the route a handle with a title and set document.title from useMatches() in the root layout.",
  angular:
    "Add title to the route, for example { path: 'orders', component: OrdersComponent, title: 'Orders' }: Angular's TitleStrategy then sets the document title on every navigation.",
  'vue-router':
    "Add meta: { title: 'About' } to the route and set document.title from to.meta.title in router.afterEach, or set the title in the component (useTitle, useHead).",
  nuxt: "Call useHead({ title: 'Orders' }) or useSeoMeta({ title: 'Orders' }) in the page's <script setup>. A titleTemplate in app.vue (useHead({ titleTemplate: '%s | Shop' })) adds the site name.",
  sveltekit:
    'Add <svelte:head><title>Orders | Shop</title></svelte:head> to the page, or return a title from its load function and render <title>{page.data.title}</title> in the root +layout.svelte.',
  'react-router-framework':
    "Export meta from the route module, for example export const meta = () => [{ title: 'Orders | Shop' }], or render <title>Orders | Shop</title> in its component (React 19).",
  'tanstack-router':
    "Give the route a head with a title, for example head: () => ({ meta: [{ title: 'Orders | Shop' }] }), and render <HeadContent /> in the root route's component.",
};

const STORED_FIX =
  "Copy meta.title into the document title on every navigation, for example router.afterEach((to) => { document.title = String(to.meta.title ?? 'Shop') }).";
const STORED_NUXT_FIX =
  "Apply the title the page stores: in app.vue, const route = useRoute(); useHead({ title: () => String(route.meta.title ?? 'Shop') }). Or call useHead({ title: 'Orders' }) in the page itself.";

/** The fix for one finding, by framework and reason. */
export function routeTitleFix(message: string): string | undefined {
  const { framework, reason } = routeTitleParts(message);
  if (!framework) return undefined;
  if (reason === 'stored-not-applied') return framework === 'nuxt' ? STORED_NUXT_FIX : STORED_FIX;
  return FIX[framework];
}
