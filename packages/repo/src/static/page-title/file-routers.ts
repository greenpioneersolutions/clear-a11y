import { posix } from 'node:path';
import type { AstNode } from '../element.js';
import {
  calleeName,
  firstDynamicImport,
  importBindings,
  keyName,
  objectKeys,
  position,
  propertyValue,
  some,
  stringValue,
  walk,
} from './ast.js';
import { readsRouteTitle, routerHookSetsTitle, titleSignals } from './evidence.js';
import {
  flatParent,
  flatPath,
  flatRouteFiles,
  isFlatIndex,
  isFlatPathless,
  isTanstackPathless,
  nuxtPageRoute,
  nuxtParentPages,
  svelteKitLayouts,
  svelteKitRoute,
  tanstackLabel,
  tanstackParent,
} from './file-routes.js';
import { ROUTE_TITLE_RULE, routeTitleMessage } from './message.js';
import {
  hasTitleText,
  join2,
  joinPath,
  lineText,
  pageMessage,
  type Project,
  type RouteTitleResult,
} from './project.js';

/**
 * Route titles for file-based routers (WCAG 2.4.2, #203): Nuxt `pages/`, SvelteKit `src/routes/`,
 * React Router framework mode and Remix route modules, and TanStack Router. Like the route-table
 * check, a page is reported only when nothing the check can follow sets a title: the page, the
 * pages and layouts around it, the app shell, and the files they import.
 */

/** `x as const`, `x satisfies T` and `(await x)` unwrapped. */
function unwrap(node: AstNode | undefined | null): AstNode | undefined {
  let n = node ?? undefined;
  while (
    n &&
    (n.type === 'TSAsExpression' ||
      n.type === 'TSSatisfiesExpression' ||
      n.type === 'TSNonNullExpression' ||
      n.type === 'AwaitExpression')
  )
    n = (n.expression ?? n.argument) as AstNode | undefined;
  return n;
}

/** The first existing file of `names` in `dir`. */
function firstOf(project: Project, dir: string, names: readonly string[]): string | undefined {
  return names.map((n) => join2(dir, n)).find((f) => project.fileSet.has(f));
}

/**
 * True when some file of the package sets the title on every navigation from a framework hook:
 * Vue Router's `afterEach` (Nuxt's `useRouter()` too), Nuxt's `nuxtApp.hook('page:finish', …)`,
 * TanStack Router's `router.subscribe(…)`. `applier` is true when code copies a stored route title
 * (`route.meta.title`) into the title.
 */
async function packageHooks(
  project: Project,
  pkg: string,
): Promise<{ all: boolean; applier: boolean }> {
  const out = { all: false, applier: false };
  for (const file of project.filesOf(pkg)) {
    if (file.endsWith('.svelte')) continue;
    const code = await project.code(file);
    if (!code || !hasTitleText(code)) continue;
    const ast = await project.ast(file);
    if (!ast || !titleSignals(ast).length) continue;
    const reads = readsRouteTitle(ast);
    if (reads) out.applier = true;
    const hook =
      routerHookSetsTitle(ast) ||
      some(
        ast,
        (n) =>
          n.type === 'CallExpression' &&
          ['hook', 'subscribe'].includes(calleeName(n) ?? '') &&
          ((n.arguments ?? []) as AstNode[]).some((a) => titleSignals(a).length > 0),
      );
    if (hook && !reads) out.all = true;
  }
  return out;
}

// --- Nuxt -----------------------------------------------------------------------------------------

const NUXT_CONFIGS = ['nuxt.config.ts', 'nuxt.config.js', 'nuxt.config.mjs', 'nuxt.config.mts'];
const SCRIPT_NAMES = ['vue', 'tsx', 'ts', 'jsx', 'js', 'mjs'];

/** `head: { title: … }` anywhere in a Nuxt config (`app.head`, Nuxt 2's `head`). */
function nuxtConfigSetsTitle(ast: AstNode): boolean {
  return some(ast, (n) => {
    if (n.type !== 'Property' || keyName(n) !== 'head') return false;
    const value = unwrap(n.value as AstNode);
    if (value?.type !== 'ObjectExpression') return true;
    const { keys, spread } = objectKeys(value);
    return spread || keys.has('title');
  });
}

/** What a Nuxt page's `definePageMeta` says about its layout and title. */
interface NuxtPageMeta {
  /** A layout name, `false` for none, `null` when computed, undefined for the default layout. */
  layout?: string | false | null;
  /** A title-like key in the page meta, kept for app code to apply. */
  stored: boolean;
}

function nuxtPageMeta(ast: AstNode): NuxtPageMeta {
  const meta: NuxtPageMeta = { stored: false };
  walk(ast, (n) => {
    if (n.type !== 'CallExpression' || calleeName(n) !== 'definePageMeta') return true;
    const arg = unwrap((n.arguments as AstNode[] | undefined)?.[0]);
    if (arg?.type !== 'ObjectExpression') {
      meta.layout = null;
      return false;
    }
    const { keys, spread } = objectKeys(arg);
    meta.stored = [...keys].some((k) => k.toLowerCase().includes('title'));
    const layout = propertyValue(arg, 'layout');
    if (layout) {
      const name = stringValue(layout);
      meta.layout =
        name !== undefined
          ? name
          : layout.type === 'Literal' && layout.value === false
            ? false
            : null;
    } else if (spread) meta.layout = null;
    return false;
  });
  return meta;
}

const flatName = (name: string) => name.split('-').join('').toLowerCase();

/**
 * Nuxt auto-imports components and composables, so a page uses them without an import. This
 * resolver gives the files a file may use that way: components whose name ends a tag the file
 * uses (`<SeoHead>` -> `components/SeoHead.vue` or `components/seo/Head.vue`), and composables or
 * utils that define a function the file calls. It over-approximates, which only keeps the check
 * quiet.
 */
function nuxtAutoImports(project: Project, pkg: string, srcDir: string) {
  const dirs = ['components', 'composables', 'utils'].map((d) => `${join2(srcDir, d)}/`);
  const pool = project.filesOf(pkg).filter((f) => dirs.some((d) => f.startsWith(d)));
  const componentsDir = dirs[0] as string;
  return async (file: string): Promise<string[]> => {
    if (!pool.length || !file.endsWith('.vue')) return [];
    const ast = await project.ast(file);
    if (!ast) return [];
    const tags = new Set<string>();
    const template = ast.templateBody as AstNode | undefined;
    if (template)
      walk(template, (n) => {
        if (n.type === 'VElement') {
          const t = flatName(String(n.rawName ?? n.name ?? ''));
          tags.add(t.startsWith('lazy') ? t.slice(4) : t);
        }
        return true;
      });
    const calls = new Set<string>();
    walk(ast, (n) => {
      if (n.type === 'CallExpression' && n.callee?.type === 'Identifier')
        calls.add(String(n.callee.name));
      return true;
    });
    const out: string[] = [];
    for (const f of pool) {
      if (f.startsWith(componentsDir)) {
        let stem = posix.basename(f).replace(/\.[^.]+$/, '');
        if (stem === 'index') stem = posix.basename(posix.dirname(f));
        const name = flatName(stem);
        if ([...tags].some((t) => t.endsWith(name))) out.push(f);
      } else {
        const code = await project.code(f);
        if (code && [...calls].some((c) => c.length > 3 && code.includes(c))) out.push(f);
      }
    }
    return out;
  };
}

/** The Nuxt source folder: Nuxt 4's `app/`, a `src/` set with `srcDir`, or the package itself. */
function nuxtSrcDir(project: Project, pkg: string): string | undefined {
  for (const dir of [join2(pkg, 'app'), join2(pkg, 'src'), pkg]) {
    const pages = join2(dir, 'pages');
    if (project.filesOf(pkg).some((f) => nuxtPageRoute(f, pages) !== undefined)) return dir;
  }
  return undefined;
}

/** Sets up Nuxt's auto-imports for a package; call before any title closure is computed. */
export function prepareNuxt(project: Project, pkg: string): void {
  const srcDir = nuxtSrcDir(project, pkg) ?? join2(pkg, 'app');
  project.autoImports.set(pkg, nuxtAutoImports(project, pkg, srcDir));
}

/** Nuxt pages of one package. */
export async function checkNuxt(
  project: Project,
  pkg: string,
  out: RouteTitleResult,
): Promise<void> {
  const srcDir = nuxtSrcDir(project, pkg);
  if (srcDir === undefined) return;
  const pagesDir = join2(srcDir, 'pages');
  const pages = project.filesOf(pkg).filter((f) => nuxtPageRoute(f, pagesDir) !== undefined);
  out.files.push(...pages);

  for (const name of NUXT_CONFIGS) {
    const code = await project.code(join2(pkg, name));
    if (code === undefined) continue;
    // @nuxtjs/seo and nuxt-seo-kit write a title for every page.
    if (code.toLowerCase().includes('seo')) return;
    const ast = await project.ast(join2(pkg, name));
    if (!ast || nuxtConfigSetsTitle(ast)) return;
  }
  // app.vue wraps every page; it is read even when it sits outside the listed folders.
  const app = join2(srcDir, 'app.vue');
  if ((await project.code(app)) !== undefined && (await project.closureSets(app))) return;
  const hooks = await packageHooks(project, pkg);
  if (hooks.all) return;

  const layoutsDir = join2(srcDir, 'layouts');
  const layouts = project.filesOf(pkg).filter((f) => posix.dirname(f) === layoutsDir);
  for (const page of pages) {
    const ast = await project.ast(page);
    if (!ast || (await project.closureSets(page))) continue;
    const meta = nuxtPageMeta(ast);
    let covered = meta.stored && hooks.applier;
    for (const parent of nuxtParentPages(page, pagesDir, project.fileSet))
      if (!covered && (await project.closureSets(parent))) covered = true;
    const wrapping =
      meta.layout === false
        ? []
        : meta.layout === null
          ? layouts
          : SCRIPT_NAMES.map((ext) => `${layoutsDir}/${meta.layout ?? 'default'}.${ext}`);
    for (const layout of wrapping)
      if (!covered && project.fileSet.has(layout) && (await project.closureSets(layout)))
        covered = true;
    if (covered) continue;
    out.messages.push(
      await pageMessage(
        project,
        page,
        'nuxt',
        nuxtPageRoute(page, pagesDir) as string,
        meta.stored ? 'stored-not-applied' : 'none',
      ),
    );
  }
}

// --- SvelteKit ------------------------------------------------------------------------------------

/** SvelteKit pages of one package. */
export async function checkSvelteKit(
  project: Project,
  pkg: string,
  out: RouteTitleResult,
): Promise<void> {
  const routesDir = join2(pkg, 'src/routes');
  const pages = project.filesOf(pkg).filter((f) => svelteKitRoute(f, routesDir) !== undefined);
  if (!pages.length) return;
  out.files.push(...pages);
  // A <title> in app.html, or a server hook that writes one into every page.
  const shell = await project.code(join2(pkg, 'src/app.html'));
  if (shell?.toLowerCase().includes('<title')) return;
  for (const f of project.filesOf(pkg)) {
    if (!posix.basename(f).startsWith('hooks.') || f.endsWith('.svelte')) continue;
    const code = await project.code(f);
    if (code?.toLowerCase().includes('<title') || (await project.setsLocally(f))) return;
  }
  for (const page of pages) {
    if (await project.closureSets(page)) continue;
    let covered = false;
    for (const layout of svelteKitLayouts(page, routesDir, project.byDir))
      if (await project.closureSets(layout)) {
        covered = true;
        break;
      }
    if (!covered)
      out.messages.push(
        await pageMessage(project, page, 'sveltekit', svelteKitRoute(page, routesDir) as string),
      );
  }
}

// --- React Router framework mode and Remix --------------------------------------------------------

/** A route of `app/routes.ts` or of the flat-routes folder. */
interface ModuleRoute {
  /** The route module, repo-relative. */
  file?: string;
  path?: string;
  index: boolean;
  /** A layout route (`layout()`, a pathless `_auth` module): never a page itself. */
  layout: boolean;
  children: ModuleRoute[];
}

const MODULE_EXT = ['tsx', 'ts', 'jsx', 'js', 'mjs'];

/** The flat-routes folder as a tree (`concerts.tsx` wraps `concerts.$city.tsx`). */
function flatTree(project: Project, pkg: string, routesDir: string): ModuleRoute[] {
  const flat = flatRouteFiles(project.filesOf(pkg), routesDir);
  const ids = new Set(flat.map((r) => r.id));
  const nodes = new Map<string, ModuleRoute>();
  for (const r of flat)
    nodes.set(r.id, {
      file: r.file,
      path: flatPath(r.segments),
      index: isFlatIndex(r.segments),
      layout: isFlatPathless(r.segments),
      children: [],
    });
  const roots: ModuleRoute[] = [];
  for (const r of flat) {
    const node = nodes.get(r.id) as ModuleRoute;
    const parent = flatParent(r, ids);
    if (parent) nodes.get(parent)?.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** The last argument that is an array: a route's children (`route(path, file, [ … ])`). */
function childArray(args: readonly AstNode[]): AstNode | undefined {
  for (let i = args.length - 1; i >= 1; i--) {
    const a = unwrap(args[i]);
    if (a?.type === 'ArrayExpression') return a;
  }
  return undefined;
}

/**
 * Routes of a React Router `app/routes.ts`: `route(path, file, children?)`, `index(file)`,
 * `layout(file, children)`, `prefix(path, children)` and `...(await flatRoutes())`. File paths are
 * relative to the app folder.
 */
function configRoutes(
  ast: AstNode,
  appDir: string,
  flat: () => ModuleRoute[],
  prefixPath?: string,
  array?: AstNode,
): ModuleRoute[] {
  let list = array;
  if (!list) {
    for (const stmt of (ast.body ?? []) as AstNode[])
      if (stmt.type === 'ExportDefaultDeclaration') list = unwrap(stmt.declaration as AstNode);
    if (list?.type !== 'ArrayExpression') return [];
  }
  const out: ModuleRoute[] = [];
  const fileOf = (n: AstNode | undefined) => {
    const s = stringValue(n);
    return s === undefined ? undefined : posix.join(appDir, s);
  };
  for (const raw of (list.elements ?? []) as Array<AstNode | null>) {
    if (!raw) continue;
    // `...(await flatRoutes())` and `...prefix('help', [ … ])` spread arrays of routes.
    const call = unwrap(raw.type === 'SpreadElement' ? (raw.argument as AstNode) : raw);
    if (call?.type !== 'CallExpression') continue;
    if (calleeName(call) === 'flatRoutes') {
      out.push(...flat());
      continue;
    }
    const args = (call.arguments ?? []) as AstNode[];
    const kids = childArray(args);
    switch (calleeName(call)) {
      case 'index': {
        const file = fileOf(args[0]);
        out.push({
          ...(file ? { file } : {}),
          path: prefixPath,
          index: true,
          layout: false,
          children: [],
        });
        break;
      }
      case 'route': {
        const path = joinPath(prefixPath ?? '/', stringValue(args[0]));
        const file = fileOf(args[1]);
        out.push({
          ...(file ? { file } : {}),
          path,
          index: false,
          layout: false,
          children: kids ? configRoutes(ast, appDir, flat, path, kids) : [],
        });
        break;
      }
      case 'layout': {
        const file = fileOf(args[0]);
        out.push({
          ...(file ? { file } : {}),
          path: prefixPath,
          index: false,
          layout: true,
          children: kids ? configRoutes(ast, appDir, flat, prefixPath, kids) : [],
        });
        break;
      }
      case 'prefix': {
        const path = joinPath(prefixPath ?? '/', stringValue(args[0]));
        if (kids) out.push(...configRoutes(ast, appDir, flat, path, kids));
        break;
      }
    }
  }
  return out;
}

/** True when a route module has a default export (a UI route, not a resource route). */
async function rendersPage(project: Project, file: string): Promise<boolean> {
  const ast = await project.ast(file);
  if (!ast) return false;
  return ((ast.body ?? []) as AstNode[]).some(
    (s) =>
      s.type === 'ExportDefaultDeclaration' ||
      (s.type === 'ExportNamedDeclaration' &&
        ((s.specifiers ?? []) as AstNode[]).some(
          (sp) => (sp.exported?.name ?? sp.exported?.value) === 'default',
        )),
  );
}

/** React Router framework mode (`@react-router/dev`) and Remix route modules of one package. */
export async function checkReactRouterFramework(
  project: Project,
  pkg: string,
  out: RouteTitleResult,
): Promise<void> {
  const appDir = join2(pkg, 'app');
  const routesDir = `${appDir}/routes`;
  const config = firstOf(project, appDir, ['routes.ts', 'routes.mts', 'routes.js', 'routes.mjs']);
  const flat = () => flatTree(project, pkg, routesDir);
  let tree: ModuleRoute[];
  if (config) {
    const ast = await project.ast(config);
    tree = ast ? configRoutes(ast, appDir, flat) : [];
  } else tree = flat();
  if (!tree.length) return;

  const pages: Array<{ file: string; label: string }> = [];
  const visit = async (nodes: readonly ModuleRoute[], inherited: boolean) => {
    for (const node of nodes) {
      const exists = !!node.file && project.fileSet.has(node.file);
      const covered = inherited || (exists && (await project.closureSets(node.file as string)));
      const leaf = !node.children.length;
      if (
        exists &&
        !node.layout &&
        (leaf || node.index) &&
        (await rendersPage(project, node.file as string))
      ) {
        out.files.push(node.file as string);
        if (!covered) pages.push({ file: node.file as string, label: node.path || '/' });
      }
      await visit(node.children, covered);
    }
  };
  const root = firstOf(
    project,
    appDir,
    MODULE_EXT.map((e) => `root.${e}`),
  );
  const rootCovers = root ? await project.closureSets(root) : false;
  await visit(tree, rootCovers);
  for (const p of pages)
    out.messages.push(await pageMessage(project, p.file, 'react-router-framework', p.label));
}

// --- TanStack Router ------------------------------------------------------------------------------

/** True for a TanStack Router or TanStack Start package name. */
export const isTanstackRouterPackage = (name: string) =>
  name.startsWith('@tanstack/') && (name.endsWith('-router') || name.endsWith('-start'));

/**
 * True when a route's options set a title in `head` (or the older `meta` option): an inline
 * function or object with a `title` key, or a value the check can't read.
 */
export function tanstackHeadSetsTitle(options: AstNode | undefined): boolean {
  const opts = unwrap(options);
  if (!opts) return false;
  if (opts.type !== 'ObjectExpression') return true;
  const value = propertyValue(opts, 'head') ?? propertyValue(opts, 'meta');
  if (!value) return false;
  const inline =
    value.type === 'ArrowFunctionExpression' ||
    value.type === 'FunctionExpression' ||
    value.type === 'ObjectExpression' ||
    value.type === 'ArrayExpression';
  if (!inline) return true;
  return some(value, (n) => n.type === 'Property' && keyName(n) === 'title');
}

interface TanRoute {
  file: string;
  /** The path as written (`/posts/$postId`, `/posts/`), or undefined for the root route. */
  path?: string;
  root: boolean;
  /** Variable the route is assigned to (code-based routes), and its parent's. */
  name?: string;
  parentName?: string;
  /** Code-based routes with a computed path. */
  opaque: boolean;
  options?: AstNode;
  /** The route sets a title itself (head, or a component that sets one). */
  sets: boolean;
  line: number;
  column: number;
}

/** The variable a route call is assigned to: `const aboutRoute = createRoute(…)`. */
function assignedName(ancestors: readonly AstNode[]): string | undefined {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i] as AstNode;
    if (a.type === 'VariableDeclarator' && a.id?.type === 'Identifier') return String(a.id.name);
    if (
      a.type === 'CallExpression' ||
      a.type === 'MemberExpression' ||
      (a.type ?? '').startsWith('TS')
    )
      continue;
    return undefined;
  }
  return undefined;
}

/** The route variable `getParentRoute: () => rootRoute` names. */
function parentName(options: AstNode | undefined): string | undefined {
  const opts = unwrap(options);
  if (opts?.type !== 'ObjectExpression') return undefined;
  const fn = propertyValue(opts, 'getParentRoute');
  const body = fn?.type === 'ArrowFunctionExpression' ? (fn.body as AstNode) : undefined;
  return body?.type === 'Identifier' ? String(body.name) : undefined;
}

/** True when a code-based route's component (local, imported or lazy) can set the title. */
async function componentSets(
  project: Project,
  file: string,
  ast: AstNode,
  options: AstNode | undefined,
): Promise<boolean> {
  const opts = unwrap(options);
  if (!opts) return false;
  if (opts.type !== 'ObjectExpression') return true;
  const value = propertyValue(opts, 'component');
  if (!value) return false;
  if (value.type === 'Identifier') {
    const spec = importBindings(ast).get(String(value.name));
    if (spec) {
      const target = project.resolve(file, spec);
      return target ? project.closureSets(target) : true;
    }
    // A component defined in the route file: read its declaration.
    let decl: AstNode | undefined;
    walk(ast, (n) => {
      if (decl) return false;
      if (
        (n.type === 'FunctionDeclaration' && n.id?.name === value.name) ||
        (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.id.name === value.name)
      )
        decl = n;
      return !decl;
    });
    return decl ? titleSignals(decl).length > 0 : true;
  }
  const lazy = firstDynamicImport(value);
  if (lazy) {
    const target = project.resolve(file, lazy);
    return target ? project.closureSets(target) : true;
  }
  return titleSignals(value).length > 0;
}

const ROOT_CALLS = new Set(['createRootRoute', 'createRootRouteWithContext']);

/** The TanStack routes of one file: file routes, lazy file routes, code-based and root routes. */
async function tanRoutesIn(
  project: Project,
  file: string,
  lazyByPath: Map<string, string[]>,
): Promise<TanRoute[]> {
  const ast = await project.ast(file);
  if (!ast) return [];
  const found: Array<{ route: Omit<TanRoute, 'sets'>; kind: 'file' | 'code' | 'root' }> = [];
  walk(ast, (n, ancestors) => {
    if (n.type !== 'CallExpression') return true;
    const callee = n.callee as AstNode;
    const opts = (n.arguments as AstNode[] | undefined)?.[0];
    const pos = position(n);
    // createFileRoute('/x')({ … }) and createLazyFileRoute('/x')({ … })
    if (callee.type === 'CallExpression') {
      const inner = calleeName(callee);
      const path = stringValue((callee.arguments as AstNode[] | undefined)?.[0]);
      if (inner === 'createLazyFileRoute' && path !== undefined) {
        lazyByPath.set(path, [...(lazyByPath.get(path) ?? []), file]);
        return false;
      }
      if (inner === 'createFileRoute' && path !== undefined) {
        found.push({
          kind: 'file',
          route: {
            file,
            path,
            root: false,
            opaque: false,
            ...(opts ? { options: opts } : {}),
            ...pos,
          },
        });
        return false;
      }
      if (inner && ROOT_CALLS.has(inner)) {
        found.push({
          kind: 'root',
          route: { file, root: true, opaque: false, ...(opts ? { options: opts } : {}), ...pos },
        });
        return false;
      }
      return true;
    }
    const name = calleeName(n);
    if (name && ROOT_CALLS.has(name)) {
      const assigned = assignedName(ancestors);
      found.push({
        kind: 'root',
        route: {
          file,
          root: true,
          opaque: false,
          ...(assigned ? { name: assigned } : {}),
          ...(opts ? { options: opts } : {}),
          ...pos,
        },
      });
      return false;
    }
    if (name === 'createRoute') {
      const o = unwrap(opts);
      const path =
        o?.type === 'ObjectExpression' ? stringValue(propertyValue(o, 'path')) : undefined;
      const id = o?.type === 'ObjectExpression' ? stringValue(propertyValue(o, 'id')) : undefined;
      const assigned = assignedName(ancestors);
      const parent = parentName(opts);
      found.push({
        kind: 'code',
        route: {
          file,
          ...(path !== undefined
            ? { path }
            : id !== undefined
              ? { path: `/_${id.split('/').join('')}` }
              : {}),
          root: false,
          opaque: path === undefined && id === undefined,
          ...(assigned ? { name: assigned } : {}),
          ...(parent ? { parentName: parent } : {}),
          ...(opts ? { options: opts } : {}),
          ...pos,
        },
      });
      return false;
    }
    return true;
  });
  const out: TanRoute[] = [];
  for (const { route, kind } of found) {
    let sets = tanstackHeadSetsTitle(route.options);
    // A file route's module is the route: everything in it and its imports counts. In a
    // code-based route file, only the route's own component does.
    const isModule =
      kind === 'file' || (kind === 'root' && posix.basename(file).startsWith('__root'));
    if (!sets)
      sets = isModule
        ? await project.closureSets(file)
        : await componentSets(project, file, ast, route.options);
    out.push({ ...route, sets });
  }
  return out;
}

/** TanStack Router routes (file-based and code-based) of one package. */
export async function checkTanStack(
  project: Project,
  pkg: string,
  out: RouteTitleResult,
): Promise<void> {
  const routes: TanRoute[] = [];
  const lazyByPath = new Map<string, string[]>();
  for (const file of project.filesOf(pkg)) {
    if (file.endsWith('.svelte') || file.endsWith('.vue')) continue;
    // The generated route tree imports every route; it is not a route itself.
    if (posix.basename(file).includes('.gen.')) continue;
    const code = await project.code(file);
    if (!code || !code.includes('@tanstack/') || !code.includes('Route')) continue;
    routes.push(...(await tanRoutesIn(project, file, lazyByPath)));
  }
  if (!routes.length) return;
  const hooks = await packageHooks(project, pkg);

  // A lazy companion (`about.lazy.tsx`) holds the component of its file route.
  for (const r of routes)
    if (!r.sets && r.path !== undefined)
      for (const lazy of lazyByPath.get(r.path) ?? [])
        if (await project.closureSets(lazy)) r.sets = true;

  const roots = routes.filter((r) => r.root);
  const rootCovers = roots.some((r) => r.sets);
  const fileRoutes = routes.filter((r) => !r.root && !r.name && r.path !== undefined);
  const codeRoutes = routes.filter((r) => !r.root && r.name);
  const reportable = [...fileRoutes, ...codeRoutes.filter((r) => !r.opaque)];
  out.files.push(...new Set(reportable.map((r) => r.file)));
  if (rootCovers || hooks.all) return;

  const byName = new Map(routes.filter((r) => r.name).map((r) => [r.name as string, r]));
  const filePaths = new Set(fileRoutes.map((r) => r.path as string));
  const byPath = new Map(fileRoutes.map((r) => [r.path as string, r]));
  const parentOf = (r: TanRoute): TanRoute | undefined =>
    r.name
      ? r.parentName
        ? byName.get(r.parentName)
        : undefined
      : (() => {
          const p = tanstackParent(r.path as string, filePaths);
          return p ? byPath.get(p) : undefined;
        })();
  const hasChild = new Set<TanRoute>();
  for (const r of reportable) {
    const p = parentOf(r);
    if (p) hasChild.add(p);
  }
  /** The route's full path, through code-based parents. */
  const fullPath = (r: TanRoute, depth = 0): string => {
    if (!r.name || depth > 20) return r.path ?? '/';
    const p = parentOf(r);
    const own = r.path ?? '';
    return p && !p.root
      ? (joinPath(fullPath(p, depth + 1), own.replace(/^\//, '')) ?? own)
      : own || '/';
  };

  for (const r of reportable) {
    const path = r.path as string;
    if (isTanstackPathless(path)) continue;
    if (hasChild.has(r) && !path.endsWith('/')) continue;
    let covered = r.sets;
    for (let p = parentOf(r), d = 0; !covered && p && d < 20; p = parentOf(p), d++)
      if (p.sets) covered = true;
    if (covered) continue;
    const code = (await project.code(r.file)) ?? '';
    const snippet = lineText(code, r.line);
    out.messages.push({
      file: r.file,
      lintRuleId: ROUTE_TITLE_RULE,
      line: r.line,
      column: r.column,
      message: routeTitleMessage('tanstack-router', tanstackLabel(fullPath(r))),
      ...(snippet ? { snippet } : {}),
    });
  }
}
