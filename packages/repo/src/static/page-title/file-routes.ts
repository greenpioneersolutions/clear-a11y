import { posix } from 'node:path';

/**
 * Pure path rules of file-based routers, for the route-title check: which files are pages, the
 * URL path each one serves, and which files wrap it. Nuxt (`pages/`), SvelteKit (`src/routes/`),
 * React Router framework mode and Remix flat routes (`app/routes/`), and TanStack Router paths.
 * Paths are repo-relative and POSIX. No regular expressions run over file contents.
 */

/** A folder segment that groups routes without adding to the URL: `(shop)`. */
const isGroup = (seg: string) => seg.startsWith('(') && seg.endsWith(')');

/** `name.ext` -> ["name", "ext"]; no dot -> [name, ""]. */
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? [name, ''] : [name.slice(0, dot), name.slice(dot + 1)];
}

// --- Nuxt -----------------------------------------------------------------------------------------

/** Extensions Nuxt reads as pages. */
const NUXT_PAGE_EXT = new Set(['vue', 'tsx', 'ts', 'jsx', 'js', 'mjs']);

/**
 * The URL path of a Nuxt page (`pages/users/[id].vue` -> "/users/[id]", `pages/index.vue` -> "/"),
 * or undefined for a file Nuxt doesn't route: outside `pagesDir`, another extension, a name or
 * folder starting with `-` (Nuxt's ignore prefix), or a test file.
 */
export function nuxtPageRoute(file: string, pagesDir: string): string | undefined {
  if (!file.startsWith(`${pagesDir}/`)) return undefined;
  const parts = file.slice(pagesDir.length + 1).split('/');
  const [stem, ext] = splitExt(parts.pop() ?? '');
  if (!NUXT_PAGE_EXT.has(ext) || !stem) return undefined;
  if (stem.includes('.')) return undefined; // users.test.ts, page.spec.ts, a.d.ts
  if (stem.startsWith('-') || parts.some((p) => p.startsWith('-'))) return undefined;
  const segs = [...parts, stem].filter((p) => !isGroup(p));
  if (segs[segs.length - 1] === 'index') segs.pop();
  return `/${segs.join('/')}`;
}

/**
 * Parent pages of a nested Nuxt page, nearest first: `pages/users/[id].vue` is rendered inside
 * `pages/users.vue` when that file exists (through its `<NuxtPage>`).
 */
export function nuxtParentPages(
  file: string,
  pagesDir: string,
  files: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  let dir = posix.dirname(file);
  while (dir.startsWith(`${pagesDir}/`)) {
    for (const ext of NUXT_PAGE_EXT) if (files.has(`${dir}.${ext}`)) out.push(`${dir}.${ext}`);
    dir = posix.dirname(dir);
  }
  return out;
}

// --- SvelteKit ------------------------------------------------------------------------------------

/** `+page.svelte` or `+page@group.svelte` (a layout reset). */
function isSveltePage(name: string): boolean {
  return name === '+page.svelte' || (name.startsWith('+page@') && name.endsWith('.svelte'));
}

/** `+layout.svelte` or `+layout@group.svelte`. */
export function isSvelteLayout(name: string): boolean {
  return name === '+layout.svelte' || (name.startsWith('+layout@') && name.endsWith('.svelte'));
}

/** The URL path of a SvelteKit page (`src/routes/(shop)/cart/+page.svelte` -> "/cart"). */
export function svelteKitRoute(file: string, routesDir: string): string | undefined {
  if (!file.startsWith(`${routesDir}/`)) return undefined;
  const parts = file.slice(routesDir.length + 1).split('/');
  if (!isSveltePage(parts.pop() ?? '')) return undefined;
  return `/${parts.filter((p) => !isGroup(p)).join('/')}`;
}

/** Layouts that wrap a SvelteKit page, nearest first, up to the routes folder. */
export function svelteKitLayouts(
  page: string,
  routesDir: string,
  filesByDir: ReadonlyMap<string, readonly string[]>,
): string[] {
  const out: string[] = [];
  let dir = posix.dirname(page);
  for (;;) {
    for (const f of filesByDir.get(dir) ?? []) if (isSvelteLayout(posix.basename(f))) out.push(f);
    if (dir === routesDir || !dir.startsWith(`${routesDir}/`)) break;
    dir = posix.dirname(dir);
  }
  return out;
}

// --- React Router framework mode and Remix flat routes --------------------------------------------

const ROUTE_MODULE_EXT = new Set(['tsx', 'ts', 'jsx', 'js', 'mjs']);

/** One route module of `app/routes/`, by the flat-routes file convention. */
export interface FlatRoute {
  file: string;
  /** The route id as written: `concerts.$city`, `_auth.login`, `_index`. */
  id: string;
  segments: string[];
}

/** Splits a flat route id on dots, keeping escaped dots (`sitemap[.]xml`) inside a segment. */
export function splitFlatId(id: string): string[] {
  const out: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of id) {
    if (ch === '[') depth++;
    else if (ch === ']' && depth > 0) depth--;
    if (ch === '.' && depth === 0) {
      out.push(current);
      current = '';
    } else current += ch;
  }
  out.push(current);
  return out;
}

/**
 * The route modules in a flat-routes folder: files right in it (`concerts.$city.tsx`) and folders
 * with a `route` module (`concerts.$city/route.tsx`). `.server` and `.client` modules are skipped.
 */
export function flatRouteFiles(files: readonly string[], routesDir: string): FlatRoute[] {
  const out: FlatRoute[] = [];
  for (const file of files) {
    if (!file.startsWith(`${routesDir}/`)) continue;
    const parts = file.slice(routesDir.length + 1).split('/');
    const [stem, ext] = splitExt(parts[parts.length - 1] ?? '');
    if (!ROUTE_MODULE_EXT.has(ext)) continue;
    let id: string;
    if (parts.length === 1) id = stem;
    else if (parts.length === 2 && stem === 'route') id = parts[0] ?? '';
    else continue;
    if (!id || id.endsWith('.server') || id.endsWith('.client')) continue;
    out.push({ file, id, segments: splitFlatId(id) });
  }
  return out;
}

/** The id of a flat route's parent: the longest other route id that is a prefix of its segments. */
export function flatParent(route: FlatRoute, ids: ReadonlySet<string>): string | undefined {
  for (let k = route.segments.length - 1; k >= 1; k--) {
    const prefix = route.segments.slice(0, k).join('.');
    if (ids.has(prefix)) return prefix;
  }
  return undefined;
}

/** `_index` ends an index route. */
export const isFlatIndex = (segments: readonly string[]) =>
  segments[segments.length - 1] === '_index';

/** A pathless layout: its last segment starts with `_` and isn't `_index` (`_auth`). */
export const isFlatPathless = (segments: readonly string[]) => {
  const last = segments[segments.length - 1] ?? '';
  return last.startsWith('_') && last !== '_index';
};

/** The URL path of a flat route: `concerts.$city` -> "/concerts/:city", `_auth.login` -> "/login". */
export function flatPath(segments: readonly string[]): string {
  const out: string[] = [];
  for (const raw of segments) {
    if (raw.startsWith('_')) continue; // _index and pathless layouts add nothing
    let seg = raw.endsWith('_') ? raw.slice(0, -1) : raw;
    seg = seg.split('[').join('').split(']').join('');
    if (seg === '$') seg = '*';
    else if (seg.startsWith('$')) seg = `:${seg.slice(1)}`;
    if (seg) out.push(seg);
  }
  return `/${out.join('/')}`;
}

// --- TanStack Router ------------------------------------------------------------------------------

/** Path segments of a TanStack route path: `/posts/$postId/` -> ["posts", "$postId"]. */
const tanSegments = (path: string) => path.split('/').filter(Boolean);

/**
 * The parent of a TanStack file route among the other route paths: `/posts/$postId` -> `/posts`,
 * the index route `/posts/` -> `/posts`, or undefined when only the root route is above it.
 */
export function tanstackParent(path: string, paths: ReadonlySet<string>): string | undefined {
  const segs = tanSegments(path);
  if (path.endsWith('/') && segs.length) {
    const layout = `/${segs.join('/')}`;
    if (layout !== path && paths.has(layout)) return layout;
  }
  for (let k = segs.length - 1; k >= 1; k--) {
    const prefix = `/${segs.slice(0, k).join('/')}`;
    if (paths.has(prefix)) return prefix;
  }
  return undefined;
}

/** A pathless layout route: its last segment starts with `_` (`/_auth`). */
export const isTanstackPathless = (path: string) =>
  !path.endsWith('/') && (tanSegments(path).pop() ?? '').startsWith('_');

/** The URL a TanStack route path serves, without pathless segments and groups. */
export function tanstackLabel(path: string): string {
  const segs = tanSegments(path).filter((s) => !s.startsWith('_') && !isGroup(s));
  return `/${segs.join('/')}`;
}
