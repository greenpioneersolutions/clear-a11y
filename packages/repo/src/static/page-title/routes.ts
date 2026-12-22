import { posix } from 'node:path';
import type { AstNode } from '../element.js';
import {
  firstDynamicImport,
  objectKeys,
  position,
  propertyName,
  propertyValue,
  snippetOf,
  stringValue,
  walk,
} from './ast.js';

/** Client-side routers whose route tables the check reads. */
export type RouterKind = 'react-router' | 'angular' | 'vue-router';

/** Packages a module imports when it defines routes for each router. */
export const ROUTER_PACKAGES: Readonly<Record<RouterKind, readonly string[]>> = {
  'react-router': ['react-router', 'react-router-dom'],
  angular: ['@angular/router'],
  'vue-router': ['vue-router'],
};

/** A component a route renders: a local name, or a module loaded lazily. */
export interface ComponentRef {
  name?: string;
  specifier?: string;
}

/** One route of a route table, as written in source. */
export interface RouteNode {
  /** `path` as written; undefined when computed or absent. */
  path?: string;
  /** React Router `index: true`. */
  index: boolean;
  line: number;
  /** 1-based. */
  column: number;
  snippet: string;
  targets: ComponentRef[];
  /** It renders something the check can't trace to a component (a variable, a call). */
  opaque: boolean;
  /** A redirect (`redirectTo`, `redirect`, `<Navigate>`), not a page. */
  redirect: boolean;
  /** A title the router applies itself: Angular's `title`. */
  ownTitle: boolean;
  /**
   * A title kept on the route for app code to apply: Vue Router `meta.title`, Angular
   * `data.title`, React Router `handle` (or a `title` key).
   */
  storedTitle: boolean;
  /** Child routes defined elsewhere: a module (`loadChildren`) or a variable name (`children: x`). */
  childrenFrom?: { specifier?: string; name?: string };
  children: RouteNode[];
  /** Name of the variable the top-level array is assigned to (`const routes = […]`). */
  declaredAs?: string;
}

/** Elements that wrap a page without being it. */
const WRAPPERS = new Set([
  'Suspense',
  'Fragment',
  'StrictMode',
  'Profiler',
  'ErrorBoundary',
  'Outlet',
  'React',
]);
const REDIRECTS = new Set(['Navigate', 'Redirect']);

/** Capitalized JSX names in an expression: `<Suspense><Cart /></Suspense>` -> Cart. */
function jsxTargets(node: AstNode | undefined): { names: string[]; redirect: boolean } {
  const names: string[] = [];
  let redirect = false;
  if (!node) return { names, redirect };
  walk(node, (n) => {
    if (n.type !== 'JSXOpeningElement') return true;
    // `<Pages.Cart />` resolves through the namespace import `Pages`.
    let name = n.name as AstNode;
    let last = '';
    if (name.type === 'JSXMemberExpression') {
      last = String(propertyName(name.property as AstNode) ?? name.property?.name ?? '');
      while (name.type === 'JSXMemberExpression') name = name.object as AstNode;
    }
    const first = name.type === 'JSXIdentifier' ? String(name.name) : '';
    const tag = last || first;
    if (REDIRECTS.has(tag)) redirect = true;
    else if (/^[A-Z]/.test(first) && !WRAPPERS.has(tag) && !WRAPPERS.has(first)) names.push(first);
    return true;
  });
  return { names: [...new Set(names)], redirect };
}

/** `Cart` -> {name}, `() => import('./Cart')` -> {specifier}, anything else -> undefined. */
function refOf(value: AstNode | undefined): ComponentRef | undefined {
  if (!value) return undefined;
  if (value.type === 'Identifier') return { name: String(value.name) };
  if (value.type === 'MemberExpression' && value.object?.type === 'Identifier')
    return { name: String(value.object.name) };
  const specifier = firstDynamicImport(value);
  if (specifier) return { specifier };
  return undefined;
}

/** `loadChildren: './admin/admin.module#AdminModule'` (old string form) or `() => import('…')`. */
function childrenModule(value: AstNode | undefined): string | undefined {
  const literal = stringValue(value);
  if (literal !== undefined) {
    const hash = literal.indexOf('#');
    return hash >= 0 ? literal.slice(0, hash) : literal;
  }
  return value ? firstDynamicImport(value) : undefined;
}

const RENDER_KEYS: Readonly<Record<RouterKind, readonly string[]>> = {
  'react-router': ['element', 'Component', 'component', 'lazy', 'children'],
  angular: ['component', 'loadComponent', 'loadChildren', 'redirectTo', 'children'],
  'vue-router': ['component', 'components', 'children', 'redirect'],
};

/** True for an object literal that looks like one route of `kind`'s route table. */
export function isRouteObject(node: AstNode, kind: RouterKind): boolean {
  if (node.type !== 'ObjectExpression') return false;
  const { keys } = objectKeys(node);
  const hasPath = keys.has('path') || (kind === 'react-router' && keys.has('index'));
  return hasPath && RENDER_KEYS[kind].some((k) => keys.has(k));
}

/** `meta: { title: … }` / `data: { pageTitle: … }`: a title-like key, or a value we can't read. */
function storesTitle(value: AstNode | undefined): boolean {
  if (!value) return false;
  if (value.type !== 'ObjectExpression') return true;
  const { keys, spread } = objectKeys(value);
  return spread || [...keys].some((k) => k.toLowerCase().includes('title'));
}

function childRoutes(
  value: AstNode | undefined,
  kind: RouterKind,
  code: string,
): { children: RouteNode[]; from?: { name: string } } {
  if (value?.type === 'Identifier') return { children: [], from: { name: String(value.name) } };
  if (value?.type !== 'ArrayExpression') return { children: [] };
  return {
    children: ((value.elements ?? []) as Array<AstNode | null>)
      .filter((e): e is AstNode => !!e && isRouteObject(e, kind))
      .map((e) => routeFromObject(e, kind, code)),
  };
}

/** One route object of a React Router, Angular or Vue Router table. */
export function routeFromObject(obj: AstNode, kind: RouterKind, code: string): RouteNode {
  const { keys } = objectKeys(obj);
  const get = (k: string) => propertyValue(obj, k);
  const targets: ComponentRef[] = [];
  let redirect = false;
  let rendersSomething = false;
  let ownTitle = false;
  let storedTitle = false;
  let childrenFrom: RouteNode['childrenFrom'];

  if (kind === 'react-router') {
    const element = get('element');
    if (element) {
      rendersSomething = true;
      const jsx = jsxTargets(element);
      redirect = jsx.redirect;
      targets.push(...jsx.names.map((name) => ({ name })));
    }
    for (const k of ['Component', 'component', 'lazy']) {
      const v = get(k);
      if (!v) continue;
      rendersSomething = true;
      const ref = refOf(v);
      if (ref) targets.push(ref);
    }
    storedTitle = keys.has('handle') || keys.has('title');
  } else if (kind === 'angular') {
    for (const k of ['component', 'loadComponent']) {
      const v = get(k);
      if (!v) continue;
      rendersSomething = true;
      const ref = refOf(v);
      if (ref) targets.push(ref);
    }
    redirect = keys.has('redirectTo');
    ownTitle = keys.has('title');
    storedTitle = storesTitle(get('data'));
    const lazy = childrenModule(get('loadChildren'));
    if (lazy) childrenFrom = { specifier: lazy };
  } else {
    const component = get('component');
    if (component) {
      rendersSomething = true;
      const ref = refOf(component);
      if (ref) targets.push(ref);
    }
    const components = get('components');
    if (components) {
      rendersSomething = true;
      if (components.type === 'ObjectExpression')
        for (const p of (components.properties ?? []) as AstNode[]) {
          const ref = refOf(p.value as AstNode | undefined);
          if (ref) targets.push(ref);
        }
    }
    redirect = keys.has('redirect') && !rendersSomething;
    storedTitle = storesTitle(get('meta'));
  }

  const { children, from } = childRoutes(get('children'), kind, code);
  const pos = position(obj);
  const index =
    kind === 'react-router' && get('index')?.type === 'Literal' && get('index')?.value === true;
  return {
    path: stringValue(get('path')),
    index: !!index,
    ...pos,
    snippet: snippetOf(code, obj),
    targets,
    opaque: rendersSomething && targets.length === 0 && !redirect,
    redirect,
    ownTitle,
    storedTitle,
    ...((childrenFrom ?? from) ? { childrenFrom: childrenFrom ?? from } : {}),
    children,
  };
}

/** A JSX attribute's value node (`element={<Cart />}` -> the JSX), or `true` for a bare attribute. */
function jsxAttr(opening: AstNode, name: string): AstNode | true | undefined {
  for (const a of (opening.attributes ?? []) as AstNode[]) {
    if (a.type !== 'JSXAttribute' || a.name?.type !== 'JSXIdentifier' || a.name.name !== name)
      continue;
    if (!a.value) return true;
    if (a.value.type === 'JSXExpressionContainer') return a.value.expression as AstNode;
    return a.value as AstNode;
  }
  return undefined;
}

const isRouteElement = (n: AstNode) =>
  n.type === 'JSXElement' &&
  n.openingElement?.name?.type === 'JSXIdentifier' &&
  n.openingElement.name.name === 'Route';

/** `<Route path="/cart" element={<Cart />} />`, with nested `<Route>`s as children. */
export function routeFromJsx(el: AstNode, code: string): RouteNode {
  const opening = el.openingElement as AstNode;
  const targets: ComponentRef[] = [];
  let redirect = false;
  let rendersSomething = false;
  const element = jsxAttr(opening, 'element');
  if (element && element !== true) {
    rendersSomething = true;
    const jsx = jsxTargets(element);
    redirect = jsx.redirect;
    targets.push(...jsx.names.map((name) => ({ name })));
  }
  for (const k of ['Component', 'component', 'lazy']) {
    const v = jsxAttr(opening, k);
    if (!v || v === true) continue;
    rendersSomething = true;
    const ref = refOf(v);
    if (ref) targets.push(ref);
  }
  // React Router 5: `render={() => <Cart />}` or `<Route path="/cart"><Cart /></Route>`.
  const render = jsxAttr(opening, 'render');
  if (render && render !== true) {
    rendersSomething = true;
    targets.push(...jsxTargets(render).names.map((name) => ({ name })));
  }
  const kids = ((el.children ?? []) as AstNode[]).filter((c) => c.type !== 'JSXText');
  const nested = kids.filter(isRouteElement);
  const content = kids.filter((c) => !isRouteElement(c));
  if (!rendersSomething && content.length) {
    rendersSomething = true;
    for (const c of content) {
      const jsx = jsxTargets(c);
      redirect ||= jsx.redirect;
      targets.push(...jsx.names.map((name) => ({ name })));
    }
  }
  const path = jsxAttr(opening, 'path');
  const index = jsxAttr(opening, 'index');
  return {
    path: path === true ? undefined : stringValue(path),
    index: index === true || (typeof index === 'object' && index.value === true),
    ...position(el),
    snippet: snippetOf(code, opening),
    targets,
    opaque: rendersSomething && targets.length === 0 && !redirect,
    redirect,
    ownTitle: false,
    storedTitle: jsxAttr(opening, 'handle') !== undefined,
    children: nested.map((c) => routeFromJsx(c, code)),
  };
}

/** The variable an array of routes is assigned to: `const routes: Routes = [ … ]` -> "routes". */
function declaredName(ancestors: readonly AstNode[]): string | undefined {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i] as AstNode;
    if (a.type === 'VariableDeclarator' && a.id?.type === 'Identifier') return String(a.id.name);
    if (a.type === 'ArrayExpression' || (a.type ?? '').startsWith('TS')) continue;
    if (a.type === 'ObjectExpression' || a.type === 'Property') continue;
    return undefined;
  }
  return undefined;
}

/**
 * Every route table in a module that imports `kind`'s router: object routes (`createBrowserRouter`,
 * `useRoutes`, Angular `Routes`, Vue Router `routes`) and React Router's `<Route>` elements. Child
 * tables in another variable of the same module are attached to their parent.
 */
export function routeTrees(program: AstNode, kind: RouterKind, code: string): RouteNode[] {
  const top: RouteNode[] = [];
  walk(program, (n, ancestors) => {
    if (kind === 'react-router' && isRouteElement(n)) {
      top.push(routeFromJsx(n, code));
      return false;
    }
    if (isRouteObject(n, kind)) {
      const route = routeFromObject(n, kind, code);
      const name = declaredName(ancestors);
      top.push(name ? { ...route, declaredAs: name } : route);
      return false;
    }
    return true;
  });
  // `children: accountRoutes` -> the routes declared as `const accountRoutes = […]`.
  const attached = new Set<RouteNode>();
  const attach = (node: RouteNode, depth: number) => {
    if (depth > 20) return;
    const name = node.childrenFrom?.name;
    if (name) {
      const kids = top.filter((t) => t.declaredAs === name && t !== node && !attached.has(t));
      for (const k of kids) attached.add(k);
      node.children.push(...kids);
    }
    for (const c of node.children) attach(c, depth + 1);
  };
  for (const t of top) attach(t, 0);
  return top.filter((t) => !attached.has(t));
}

/** Route path segments of the Next.js App Router that are not part of the URL. */
const isGroup = (seg: string) => seg.startsWith('(') && seg.endsWith(')') && !seg.startsWith('(.');

const PAGE_FILE = /^page\.(tsx|ts|jsx|js|mjs)$/;
const LAYOUT_FILE = /^(layout|head)\.(tsx|ts|jsx|js|mjs)$/;

/**
 * The URL path of a Next.js App Router page (`app/(shop)/orders/page.tsx` -> "/orders"), or
 * undefined when the file is not a page of its own: not `page.*`, in a private folder (`_lib`), a
 * parallel-route slot (`@modal`) or an intercepting route (`(.)photo`).
 */
export function nextAppRoute(file: string, appDir: string): string | undefined {
  if (!file.startsWith(`${appDir}/`)) return undefined;
  const parts = file.slice(appDir.length + 1).split('/');
  const name = parts.pop() ?? '';
  if (!PAGE_FILE.test(name)) return undefined;
  if (parts.some((p) => p.startsWith('_') || p.startsWith('@') || p.startsWith('(.')))
    return undefined;
  return `/${parts.filter((p) => !isGroup(p)).join('/')}`;
}

/** Layout and head files that wrap an App Router page, nearest first, up to the app folder. */
export function nextLayoutChain(
  page: string,
  appDir: string,
  filesByDir: ReadonlyMap<string, readonly string[]>,
): string[] {
  const out: string[] = [];
  let dir = posix.dirname(page);
  for (;;) {
    for (const f of filesByDir.get(dir) ?? []) if (LAYOUT_FILE.test(posix.basename(f))) out.push(f);
    if (dir === appDir || !dir.startsWith(appDir)) break;
    dir = posix.dirname(dir);
  }
  return out;
}

/** Files of the Pages Router that are not pages: `_app`, `_document`, `_error`, API routes. */
const SPECIAL_PAGE = /^_(app|document|error)\.(tsx|ts|jsx|js|mjs)$/;
const PAGE_EXT = /\.(tsx|ts|jsx|js|mjs)$/;

/** The URL path of a Next.js Pages Router page (`pages/orders/index.tsx` -> "/orders"). */
export function nextPagesRoute(file: string, pagesDir: string): string | undefined {
  if (!file.startsWith(`${pagesDir}/`)) return undefined;
  const rel = file.slice(pagesDir.length + 1);
  const name = posix.basename(rel);
  if (!PAGE_EXT.test(name) || SPECIAL_PAGE.test(name)) return undefined;
  if (rel === 'api' || rel.startsWith('api/')) return undefined;
  const noExt = rel.replace(PAGE_EXT, '');
  const path = noExt === 'index' ? '' : noExt.endsWith('/index') ? noExt.slice(0, -6) : noExt;
  return `/${path}`;
}
