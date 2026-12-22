import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';
import type { AstNode } from '../element.js';

/**
 * Parsing and walking helpers for the route-title check. Source is parsed with the same parsers the
 * lint layer uses (typescript-eslint, vue-eslint-parser), in memory: no repo config, no type
 * information, no code from the repo is run.
 */

/** Keys that never lead to child nodes (or lead back up). */
const SKIP_KEYS = new Set(['parent', 'loc', 'range', 'tokens', 'comments', 'templateBody']);

const isNode = (v: unknown): v is AstNode =>
  !!v && typeof v === 'object' && typeof (v as AstNode).type === 'string';

/** Child nodes of `node`, in source order. */
export function childNodes(node: AstNode): AstNode[] {
  const out: AstNode[] = [];
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const v = node[key] as unknown;
    if (Array.isArray(v)) {
      for (const item of v) if (isNode(item)) out.push(item);
    } else if (isNode(v)) out.push(v);
  }
  return out;
}

/**
 * Depth-first walk. `visit` returns false to skip a node's children. `ancestors` is the path from
 * the root to the node's parent. Iterative, so deep ASTs can't overflow the stack.
 */
export function walk(
  root: AstNode,
  visit: (node: AstNode, ancestors: readonly AstNode[]) => boolean | void,
): void {
  const stack: Array<{ node: AstNode; ancestors: AstNode[] }> = [{ node: root, ancestors: [] }];
  while (stack.length) {
    const { node, ancestors } = stack.pop() as { node: AstNode; ancestors: AstNode[] };
    if (visit(node, ancestors) === false) continue;
    const kids = childNodes(node);
    const path = [...ancestors, node];
    for (let i = kids.length - 1; i >= 0; i--)
      stack.push({ node: kids[i] as AstNode, ancestors: path });
  }
}

/** True when `pred` holds for `root` or any node below it. */
export function some(root: AstNode, pred: (node: AstNode) => boolean): boolean {
  let found = false;
  walk(root, (n) => {
    if (found) return false;
    if (pred(n)) {
      found = true;
      return false;
    }
    return true;
  });
  return found;
}

/** Source extensions the route-title check reads. */
export const SCRIPT_EXTENSIONS = ['tsx', 'ts', 'jsx', 'js', 'mjs', 'cjs', 'mts', 'cts', 'vue'];

/**
 * Parses one source file into an ESTree Program (a Vue file's `templateBody` included). Returns
 * undefined when it doesn't parse: the check then knows nothing about the file.
 */
export function parseSource(file: string, code: string): AstNode | undefined {
  const options = {
    ecmaVersion: 'latest' as const,
    sourceType: 'module' as const,
    loc: true,
    range: true,
    // The file name picks JSX or TypeScript parsing for known extensions (.ts never parses JSX).
    filePath: file,
    ecmaFeatures: { jsx: true },
  };
  try {
    if (file.endsWith('.vue'))
      return (
        vueParser as unknown as Linter.Parser & {
          parseForESLint: (c: string, o: unknown) => { ast: AstNode };
        }
      ).parseForESLint(code, { ...options, parser: tseslint.parser }).ast;
    return (
      tseslint.parser as unknown as { parseForESLint: (c: string, o: unknown) => { ast: AstNode } }
    ).parseForESLint(code, options).ast;
  } catch {
    return undefined;
  }
}

/** Name of an Identifier, or of a non-computed property (`a.b` -> "b", `a['b']` -> "b"). */
export function propertyName(node: AstNode | undefined | null): string | undefined {
  if (!node) return undefined;
  if (node.type === 'Identifier' || node.type === 'PrivateIdentifier') return String(node.name);
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions?.length === 0)
    return String(node.quasis?.[0]?.value?.cooked ?? '');
  return undefined;
}

/** The key of an object Property (`title: …`, `'title': …`, `['title']: …`). */
export function keyName(prop: AstNode): string | undefined {
  if (prop.type !== 'Property') return undefined;
  if (prop.computed && prop.key?.type !== 'Literal') return undefined;
  return propertyName(prop.key as AstNode);
}

/** The value of property `key` in an ObjectExpression, if it is written there. */
export function propertyValue(obj: AstNode, key: string): AstNode | undefined {
  for (const p of (obj.properties ?? []) as AstNode[])
    if (keyName(p) === key) return (p.value as AstNode) ?? undefined;
  return undefined;
}

/** The keys of an ObjectExpression's properties; `spread` is true when it has `...x`. */
export function objectKeys(obj: AstNode): { keys: Set<string>; spread: boolean } {
  const keys = new Set<string>();
  let spread = false;
  for (const p of (obj.properties ?? []) as AstNode[]) {
    if (p.type === 'SpreadElement') spread = true;
    const k = keyName(p);
    if (k !== undefined) keys.add(k);
  }
  return { keys, spread };
}

/** The member name a call goes to: `useTitle(…)` -> "useTitle", `this.title.setTitle(…)` -> "setTitle". */
export function calleeName(call: AstNode): string | undefined {
  const c = call.callee as AstNode | undefined;
  if (!c) return undefined;
  if (c.type === 'Identifier') return String(c.name);
  if (c.type === 'MemberExpression') return propertyName(c.property as AstNode);
  return undefined;
}

/** A string literal's value (plain or a template with no expressions). */
export function stringValue(node: AstNode | undefined | null): string | undefined {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions?.length === 0)
    return String(node.quasis?.[0]?.value?.cooked ?? '');
  return undefined;
}

/** Import specifiers a module loads: static, re-exports, dynamic `import('…')` and `require('…')`. */
export function importSpecifiers(program: AstNode): string[] {
  const out = new Set<string>();
  walk(program, (n) => {
    if (
      (n.type === 'ImportDeclaration' && n.importKind !== 'type') ||
      ((n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') &&
        n.exportKind !== 'type')
    ) {
      const s = stringValue(n.source as AstNode);
      if (s) out.add(s);
    } else if (n.type === 'ImportExpression') {
      const s = stringValue(n.source as AstNode);
      if (s) out.add(s);
    } else if (
      n.type === 'CallExpression' &&
      n.callee?.type === 'Identifier' &&
      n.callee.name === 'require'
    ) {
      const s = stringValue((n.arguments as AstNode[] | undefined)?.[0]);
      if (s) out.add(s);
    }
    return true;
  });
  return [...out];
}

/**
 * True when the module imports anything from one of `pkgs` (or `pkg/…`), type-only imports
 * included: a route table typed `RouteObject[]` may import nothing else from the router.
 */
export function importsFrom(program: AstNode, pkgs: readonly string[]): boolean {
  const matches = (s: string | undefined) =>
    !!s && pkgs.some((p) => s === p || s.startsWith(`${p}/`));
  const body = Array.isArray(program.body) ? (program.body as AstNode[]) : [];
  if (body.some((n) => n.type === 'ImportDeclaration' && matches(stringValue(n.source as AstNode))))
    return true;
  return importSpecifiers(program).some(matches);
}

/**
 * Local names bound to imports (`import Cart from './Cart'`, `import { Cart } from './pages'`) and
 * to lazy components (`const Cart = lazy(() => import('./Cart'))`, `defineAsyncComponent(…)`,
 * `loadable(…)`), mapped to the specifier they load.
 */
export function importBindings(program: AstNode): Map<string, string> {
  const out = new Map<string, string>();
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.importKind === 'type') continue;
    const source = stringValue(stmt.source as AstNode);
    if (!source) continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[])
      if (spec.local?.name) out.set(String(spec.local.name), source);
  }
  walk(program, (n) => {
    if (n.type !== 'VariableDeclarator' || n.id?.type !== 'Identifier' || !n.init) return true;
    if (n.init.type !== 'CallExpression') return true;
    const name = calleeName(n.init as AstNode);
    if (!name || !LAZY_WRAPPERS.has(name)) return true;
    const spec = firstDynamicImport(n.init as AstNode);
    if (spec) out.set(String(n.id.name), spec);
    return true;
  });
  return out;
}

const LAZY_WRAPPERS = new Set(['lazy', 'defineAsyncComponent', 'loadable', 'lazyWithPreload']);

/** The first `import('…')` with a literal specifier inside `node`. */
export function firstDynamicImport(node: AstNode): string | undefined {
  let spec: string | undefined;
  walk(node, (n) => {
    if (spec) return false;
    if (n.type === 'ImportExpression') spec = stringValue(n.source as AstNode);
    return !spec;
  });
  return spec;
}

/** Names declared at the top level of a module (functions, classes, variables). */
export function topLevelNames(program: AstNode): Set<string> {
  const out = new Set<string>();
  for (const raw of (program.body ?? []) as AstNode[]) {
    const stmt =
      (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration') &&
      raw.declaration
        ? (raw.declaration as AstNode)
        : raw;
    if ((stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') && stmt.id)
      out.add(String(stmt.id.name));
    if (stmt.type === 'VariableDeclaration')
      for (const d of (stmt.declarations ?? []) as AstNode[])
        if (d.id?.type === 'Identifier') out.add(String(d.id.name));
  }
  return out;
}

/** Whitespace collapsed and cut to 200 characters, for evidence. */
export function snippetOf(code: string, node: AstNode): string {
  const [s, e] = (node.range ?? [0, 0]) as [number, number];
  const text = code
    .slice(s, Math.min(e, s + 2000))
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/** 1-based line and column of a node. */
export function position(node: AstNode): { line: number; column: number } {
  const start = node.loc?.start as { line: number; column: number } | undefined;
  return { line: start?.line ?? 1, column: (start?.column ?? 0) + 1 };
}
