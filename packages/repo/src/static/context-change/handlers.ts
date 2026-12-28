/**
 * What an event handler does, read from its source (WCAG 3.2.1 and 3.2.2, #231 section 5): does it
 * load another page, open a window or submit a form? Pure: ESTree nodes in (from typescript-eslint
 * or the script of a Vue file), plain data out, so it is unit-tested without ESLint.
 */
import type { AstNode } from '../element.js';

/** The change of context a handler starts. */
export type ContextChangeKind = 'navigation' | 'new-window' | 'submit';

export interface ContextChangeAction {
  kind: ContextChangeKind;
  /** The call or assignment as written, shortened: "router.push()", "window.location.href =". */
  code: string;
  /**
   * 1-based line of the call or assignment in the parsed source, when the parser gave locations.
   * Lets a runtime finding on the same element point at the handler line (#397).
   */
  line?: number;
  /**
   * True when the action is in a named function the handler calls or names (`onChange={go}`),
   * false when it is in the handler code bound on the element itself.
   */
  followed?: boolean;
  /**
   * Repo-relative POSIX path of the module the action is in, when the handler was followed into a
   * function imported from a local module (`import { goTo } from './nav'`). Unset for the file's
   * own code.
   */
  file?: string;
}

/** Functions of one file by name: declarations, `const f = () => …`, object and class methods. */
export type FunctionIndex = ReadonlyMap<string, readonly AstNode[]>;

/** The functions one imported name stands for, read from a local module (`imports.ts`). */
export interface ImportedFunctions {
  functions: readonly AstNode[];
  /** The imported module's own functions, so its local helpers are followed too. */
  index: FunctionIndex;
  /** Repo-relative POSIX path of the module. */
  file: string;
}

/** Looks up a name the file imports: undefined when it isn't imported from a readable module. */
export type ImportResolver = (localName: string) => ImportedFunctions | undefined;

/** Keys that never lead to child nodes (or lead back up). */
const SKIP_KEYS = new Set(['parent', 'loc', 'range', 'tokens', 'comments', 'sourceSpan']);

/** Most nodes read for one handler, its helpers included: a handler is a few lines. */
const MAX_NODES = 20_000;
/** How many local functions deep a handler is followed (`onChange` -> `go` -> `navigate`). */
const MAX_DEPTH = 3;

const isFunction = (n: AstNode | undefined | null): boolean =>
  !!n &&
  (n.type === 'ArrowFunctionExpression' ||
    n.type === 'FunctionExpression' ||
    n.type === 'FunctionDeclaration');

/** Calls `visit` on every object node directly below `node`. */
function eachChild(node: AstNode, visit: (child: AstNode) => void): void {
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key) || !value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (const v of value) if (v && typeof v === 'object' && typeof v.type === 'string') visit(v);
    } else if (typeof (value as AstNode).type === 'string') visit(value as AstNode);
  }
}

/** The name of a property key (`go`, `'go'`), if it is a plain one. */
function keyName(key: AstNode | undefined, computed: boolean): string | undefined {
  if (!key || computed) return undefined;
  if (key.type === 'Identifier' || key.type === 'PrivateIdentifier') return String(key.name);
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return undefined;
}

/** `useCallback(fn, deps)`, `useMemo`-free: the function a hook wraps, else the node itself. */
function unwrapHook(init: AstNode | undefined | null): AstNode | undefined {
  if (!init) return undefined;
  if (isFunction(init)) return init;
  if (init.type === 'CallExpression') {
    const callee = init.callee as AstNode;
    const name =
      callee.type === 'Identifier'
        ? String(callee.name)
        : callee.type === 'MemberExpression'
          ? keyName(callee.property as AstNode, !!callee.computed)
          : undefined;
    const first = (init.arguments as AstNode[] | undefined)?.[0];
    if (name === 'useCallback' && first && isFunction(first)) return first;
  }
  return undefined;
}

/**
 * Every named function in a program: function declarations, variables that hold a function (or a
 * `useCallback` of one), object methods (Vue's `methods: { go() {} }`) and class methods and
 * fields. Names may repeat; each holds all its functions.
 */
export function indexFunctions(program: AstNode): FunctionIndex {
  const index = new Map<string, AstNode[]>();
  const add = (name: string | undefined, fn: AstNode | undefined) => {
    if (!name || !fn) return;
    const list = index.get(name) ?? [];
    list.push(fn);
    index.set(name, list);
  };
  let seen = 0;
  const walk = (node: AstNode) => {
    if (++seen > MAX_NODES * 5) return;
    switch (node.type) {
      case 'FunctionDeclaration':
        add(node.id?.name ? String(node.id.name) : undefined, node);
        break;
      case 'VariableDeclarator':
        if (node.id?.type === 'Identifier') add(String(node.id.name), unwrapHook(node.init));
        break;
      case 'Property':
        if (isFunction(node.value)) add(keyName(node.key, !!node.computed), node.value);
        break;
      case 'MethodDefinition':
      case 'PropertyDefinition':
        add(keyName(node.key, !!node.computed), unwrapHook(node.value));
        break;
    }
    eachChild(node, walk);
  };
  walk(program);
  return index;
}

/**
 * The parts of a member chain as written: `this.$router.push` -> ["this", "$router", "push"],
 * `formRef.current?.submit` -> ["formRef", "current", "submit"]. Computed parts are "[]".
 */
export function memberPath(node: AstNode | undefined | null): string[] {
  const parts: string[] = [];
  let n = node;
  for (let i = 0; n && i < 20; i++) {
    if (n.type === 'ChainExpression' || n.type === 'TSNonNullExpression') {
      n = n.expression as AstNode;
      continue;
    }
    if (n.type === 'MemberExpression') {
      parts.unshift(keyName(n.property as AstNode, !!n.computed) ?? '[]');
      n = n.object as AstNode;
      continue;
    }
    if (n.type === 'Identifier') parts.unshift(String(n.name));
    else if (n.type === 'ThisExpression') parts.unshift('this');
    else if (n.type === 'CallExpression') parts.unshift(`${memberPath(n.callee).join('.')}()`);
    else parts.unshift('?');
    break;
  }
  return parts;
}

/**
 * Objects that route: `router`, `this.$router`, `Router` (next/router), `appRouter`, `history`
 * (React Router 5's `useHistory()`, `window.history`) and `navigation` (the Navigation API). Not
 * any name that contains "history" (`searchHistory.push(term)` is an array).
 */
const isRouterLike = (name: string) =>
  /^\$?(router|history|navigation)$/i.test(name) || /Router(\(\))?$/.test(name);
/** Methods that change the route on a router, `history` (React Router 5) or the Navigation API. */
const ROUTE_METHODS = new Set([
  'push',
  'replace',
  'navigate',
  'navigateByUrl',
  'go',
  'back',
  'forward',
]);
/** Bare calls that change the route: React Router's `navigate`, Nuxt's `navigateTo`. */
const ROUTE_FUNCTIONS = new Set(['navigate', 'navigateTo']);
/** Objects that are the browser's own window. */
const WINDOWS = new Set(['window', 'globalThis', 'self', 'top', 'parent']);
/** Parts of `location` whose change loads a page (`hash` stays on it). */
const LOCATION_PARTS = new Set(['href', 'pathname', 'search', 'host', 'hostname', 'origin']);

const shortCode = (parts: readonly string[]) => {
  const s = parts.join('.');
  return s.length > 60 ? `…${s.slice(-59)}` : s;
};

/**
 * True when a router call only changes the query or hash of the current route, like a filter
 * that keeps the URL in step (`router.replace({ query: { sort } })`): content changes, the
 * context doesn't.
 */
function onlyQuery(args: readonly AstNode[]): boolean {
  const first = args[0];
  if (!first || first.type !== 'ObjectExpression') return false;
  const keys = (first.properties as AstNode[]).map((p) =>
    p.type === 'Property' ? keyName(p.key, !!p.computed) : undefined,
  );
  return keys.length > 0 && keys.every((k) => k === 'query' || k === 'hash');
}

/** The change of context one call starts, if any. */
function callAction(call: AstNode): ContextChangeAction | undefined {
  const path = memberPath(call.callee as AstNode);
  const method = path[path.length - 1] ?? '';
  const owner = path[path.length - 2];
  const code = `${shortCode(path)}()`;
  const args = (call.arguments ?? []) as AstNode[];
  if (path.length === 1 && ROUTE_FUNCTIONS.has(method)) return { kind: 'navigation', code };
  if (!owner) return undefined;
  if (method === 'open' && WINDOWS.has(owner)) return { kind: 'new-window', code };
  if (owner === 'location' && ['assign', 'replace', 'reload'].includes(method))
    return { kind: 'navigation', code };
  // form.submit() takes no argument; requestSubmit(submitter) one. `api.submit(order)` isn't a form.
  if (
    (method === 'submit' && args.length === 0) ||
    (method === 'requestSubmit' && args.length <= 1)
  )
    return { kind: 'submit', code };
  if (ROUTE_METHODS.has(method) && isRouterLike(owner)) {
    if ((method === 'push' || method === 'replace') && onlyQuery(args)) return undefined;
    return { kind: 'navigation', code };
  }
  return undefined;
}

/** The change of context one assignment starts: `window.location.href = url`. */
function assignAction(node: AstNode): ContextChangeAction | undefined {
  const path = memberPath(node.left as AstNode);
  const last = path[path.length - 1] ?? '';
  const before = path[path.length - 2];
  const viaLocation =
    (last === 'location' &&
      (path.length === 1 || WINDOWS.has(path[0] ?? '') || path[0] === 'document')) ||
    (before === 'location' && LOCATION_PARTS.has(last));
  return viaLocation ? { kind: 'navigation', code: `${shortCode(path)} =` } : undefined;
}

/** Local functions a node names: `go`, `this.go`, `go(x)`. */
function localTargets(node: AstNode, index: FunctionIndex): readonly AstNode[] {
  if (node.type === 'Identifier') return index.get(String(node.name)) ?? [];
  if (node.type === 'MemberExpression' && (node.object as AstNode)?.type === 'ThisExpression') {
    const name = keyName(node.property as AstNode, !!node.computed);
    return name ? (index.get(name) ?? []) : [];
  }
  return [];
}

/** Where the code being walked lives: the file's own functions, or an imported module's. */
interface Scope {
  index: FunctionIndex;
  /** Set inside an imported module. */
  file?: string;
}

/**
 * The changes of context a handler starts: the calls and assignments in its code, and in the
 * local functions it calls or names, up to three functions deep. `handler` is what the template
 * binds: a function, a name (`onChange={go}`, `@change="go"`), a call (`go($event)`) or a
 * statement list. A handler passed in from outside (`props.onChange`) can't be read and gives
 * nothing. The first action of each kind is kept, in source order, with its line and whether it
 * was found in a followed function.
 *
 * With `imports`, a name that isn't one of the file's own functions is looked up among its imports
 * from local modules (#397): the imported function is followed, with that module's own helpers,
 * and an action found there carries the module's `file`. Only one module deep: imports of the
 * imported module are not followed. `importsFrom` is the function depth from which a bare name may
 * be an import: 0 for JSX and Vue, whose handler code sees the file's imports; 1 for an Angular
 * template, whose names are the component's members and whose class methods see the imports.
 */
export function handlerActions(
  handler: AstNode,
  index: FunctionIndex,
  imports?: ImportResolver,
  importsFrom = 0,
): ContextChangeAction[] {
  const found = new Map<ContextChangeKind, ContextChangeAction>();
  const followed = new Set<AstNode>();
  let budget = MAX_NODES;
  const home: Scope = { index };
  const keep = (
    action: ContextChangeAction | undefined,
    node: AstNode,
    depth: number,
    scope: Scope,
  ) => {
    if (!action || found.has(action.kind)) return;
    const line = (node.loc as { start?: { line?: unknown } } | undefined)?.start?.line;
    found.set(action.kind, {
      ...action,
      ...(typeof line === 'number' && line > 0 ? { line } : {}),
      followed: depth > 0,
      ...(scope.file ? { file: scope.file } : {}),
    });
  };
  const walk = (node: AstNode, depth: number, scope: Scope) => {
    if (--budget < 0) return;
    if (node.type === 'CallExpression') {
      const action = callAction(node);
      keep(action, node, depth, scope);
      if (!action) follow(node.callee as AstNode, depth, scope);
    } else if (node.type === 'AssignmentExpression') {
      keep(assignAction(node), node, depth, scope);
    }
    eachChild(node, (c) => walk(c, depth, scope));
  };
  const enter = (fns: readonly AstNode[], depth: number, scope: Scope) => {
    for (const fn of fns) {
      if (followed.has(fn)) continue;
      followed.add(fn);
      walk(fn, depth + 1, scope);
    }
  };
  const follow = (node: AstNode, depth: number, scope: Scope) => {
    if (depth >= MAX_DEPTH) return;
    const local = localTargets(node, scope.index);
    if (local.length) {
      enter(local, depth, scope);
      return;
    }
    // Not one of this file's functions: an import from a local module, one module deep.
    if (scope.file || !imports || depth < importsFrom || node.type !== 'Identifier') return;
    const imported = imports(String(node.name));
    if (imported?.functions.length)
      enter(imported.functions, depth, { index: imported.index, file: imported.file });
  };
  // A bare name or `this.name` as the handler: follow it like a call.
  follow(handler, 0, home);
  walk(handler, 0, home);
  return [...found.values()];
}

/** What a file imports under one local name: the module specifier and the name exported there. */
export interface ImportBinding {
  /** The module specifier as written: `./nav`, `../lib/region`, `react-router-dom`. */
  source: string;
  /** The exported name: `goTo` for `import { goTo }` or `import { goTo as go }`, `default`. */
  imported: string;
}

/**
 * Pure: the value imports of a module's top level by local name. Default and named imports;
 * namespace imports (`import * as nav`) and type-only imports are left out.
 */
export function importBindings(program: AstNode): Map<string, ImportBinding> {
  const out = new Map<string, ImportBinding>();
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.importKind === 'type') continue;
    const source = (stmt.source as AstNode | undefined)?.value;
    if (typeof source !== 'string') continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[]) {
      const local = spec.local?.type === 'Identifier' ? String(spec.local.name) : undefined;
      if (!local) continue;
      if (spec.type === 'ImportDefaultSpecifier') out.set(local, { source, imported: 'default' });
      else if (spec.type === 'ImportSpecifier' && spec.importKind !== 'type') {
        const imported = keyName(spec.imported as AstNode, false);
        if (imported) out.set(local, { source, imported });
      }
    }
  }
  return out;
}

/**
 * Pure: the functions a module exports by exported name (`default` for its default export):
 * `export function f`, `export const f = () => …`, `export { f }`, `export { g as f }`,
 * `export default function …` and `export default f`. Re-exports from another module
 * (`export { f } from './x'`) are listed by `reExports` instead.
 */
export function exportedFunctions(program: AstNode, index: FunctionIndex): FunctionIndex {
  const out = new Map<string, AstNode[]>();
  const add = (name: string | undefined, fns: readonly (AstNode | undefined)[]) => {
    const list = fns.filter((f): f is AstNode => !!f);
    if (!name || !list.length) return;
    out.set(name, [...(out.get(name) ?? []), ...list]);
  };
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type === 'ExportNamedDeclaration' && !stmt.source) {
      const decl = stmt.declaration as AstNode | null | undefined;
      if (decl?.type === 'FunctionDeclaration' && decl.id?.name) add(String(decl.id.name), [decl]);
      else if (decl?.type === 'VariableDeclaration') {
        for (const d of (decl.declarations ?? []) as AstNode[])
          if (d.id?.type === 'Identifier') add(String(d.id.name), [unwrapHook(d.init)]);
      }
      for (const spec of (stmt.specifiers ?? []) as AstNode[]) {
        if (
          spec.type !== 'ExportSpecifier' ||
          stmt.exportKind === 'type' ||
          spec.exportKind === 'type'
        )
          continue;
        const local = keyName(spec.local as AstNode, false);
        const exported = keyName(spec.exported as AstNode, false);
        if (local) add(exported, index.get(local) ?? []);
      }
    } else if (stmt.type === 'ExportDefaultDeclaration') {
      const decl = stmt.declaration as AstNode | undefined;
      if (isFunction(decl)) add('default', [decl]);
      else if (decl?.type === 'Identifier') add('default', index.get(String(decl.name)) ?? []);
      else add('default', [unwrapHook(decl)]);
    }
  }
  return out;
}

/** What a module passes on from other modules (`export { f } from './x'`, `export * from './y'`). */
export interface ReExports {
  /** By exported name: the module it comes from and its name there. */
  named: Map<string, ImportBinding>;
  /** Modules whose named exports are all passed on (`export * from './y'`), in source order. */
  star: string[];
}

/**
 * Pure: a module's re-exports, for a barrel file such as `lib/index.ts`. `export { f } from './x'`,
 * `export { g as f } from './x'`, `export { default as f } from './x'` and `export * from './y'`.
 * Type-only re-exports and `export * as ns from './y'` (a namespace, not a function) are left out.
 */
export function reExports(program: AstNode): ReExports {
  const out: ReExports = { named: new Map(), star: [] };
  for (const stmt of (program.body ?? []) as AstNode[]) {
    const source = (stmt.source as AstNode | null | undefined)?.value;
    if (typeof source !== 'string' || stmt.exportKind === 'type') continue;
    if (stmt.type === 'ExportAllDeclaration') {
      if (!stmt.exported) out.star.push(source);
    } else if (stmt.type === 'ExportNamedDeclaration') {
      for (const spec of (stmt.specifiers ?? []) as AstNode[]) {
        if (spec.type !== 'ExportSpecifier' || spec.exportKind === 'type') continue;
        const imported = keyName(spec.local as AstNode, false);
        const exported = keyName(spec.exported as AstNode, false);
        if (imported && exported) out.named.set(exported, { source, imported });
      }
    }
  }
  return out;
}
