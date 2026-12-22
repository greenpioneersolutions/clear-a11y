import type { AstNode } from '../element.js';
import { calleeName, objectKeys, propertyName, some, walk } from './ast.js';

/**
 * What in one module can set the document's title (WCAG 2.4.2). Each signal is read from the AST,
 * so comments and strings never count. The list errs on the side of "this sets a title": a false
 * signal only hides a question, a missed one asks about a page that is fine.
 */
export type TitleSignalKind =
  | 'document.title'
  | 'title-element'
  | 'title-component'
  | 'title-prop'
  | 'title-call'
  | 'metadata'
  | 'route-module-meta'
  | 'title-strategy';

export interface TitleSignal {
  kind: TitleSignalKind;
  line: number;
}

/** Calls that set the title or head: unhead/@vueuse/head/Nuxt, vue-meta, react-meta. */
const HEAD_CALLS = new Set([
  'useHead',
  'useHeadSafe',
  'useServerHead',
  'useSeoMeta',
  'useServerSeoMeta',
  'useMeta',
]);

/**
 * A title hook or setter by name: `useTitle`, `useDocumentTitle`, `usePageTitle`, Angular's
 * `Title.setTitle`, `setPageTitle`, `updateTitle`. A state setter named `setTitle` also counts:
 * that only ever hides a question.
 */
export function isTitleCallName(name: string): boolean {
  if (HEAD_CALLS.has(name)) return true;
  if (!name.endsWith('Title') || name.length <= 'Title'.length) return false;
  return name.startsWith('use') || name.startsWith('set') || name.startsWith('update');
}

/** Components that render the document title themselves (`<Title>`, react-document-title). */
export const TITLE_COMPONENTS: ReadonlySet<string> = new Set([
  'Title',
  'DocumentTitle',
  'PageTitle',
]);

/** Props that pass a document title to a head, SEO or layout component. */
const TITLE_PROPS = new Set([
  'title',
  'pageTitle',
  'documentTitle',
  'metaTitle',
  'seoTitle',
  'headTitle',
  'defaultTitle',
  'titleTemplate',
]);

/**
 * Component names that usually put their `title` prop into the document head: `<Helmet>`,
 * `<NextSeo>`, `<Seo>`, `<Head>`, `<Meta>`, and layouts and page shells (`<Layout title>`,
 * `<PageLayout title>`, `<AppShell title>`). `<Card title>` or `<Section title>` don't count.
 */
const HEAD_LIKE = [
  'head',
  'helmet',
  'seo',
  'meta',
  'layout',
  'page',
  'document',
  'shell',
  'screen',
];

/** Lowercased, hyphens dropped: `page-title` and `pageTitle` both give "pagetitle". */
const flat = (name: string) => name.split('-').join('').toLowerCase();
const FLAT_TITLE_PROPS = new Set([...TITLE_PROPS].map(flat));

/** True for a prop that passes a document title (`title`, `pageTitle`, Vue's `page-title`). */
export function isTitleProp(name: string): boolean {
  return FLAT_TITLE_PROPS.has(flat(name));
}

/**
 * True for a component name that usually puts its `title` prop into the head (`Seo`, `PageLayout`,
 * `MetaTags`, Vue's `page-layout`). Lowercase names are elements, never components.
 */
export function isHeadLikeComponent(name: string): boolean {
  if (!/^[A-Z]/.test(name) && !name.includes('-')) return false;
  const lower = name.toLowerCase();
  return HEAD_LIKE.some((h) => lower.includes(h));
}

/** The name a Vue template attribute binds: `title`, `:title` and `v-bind:title` give "title". */
function vueAttrName(attr: AstNode): string | undefined {
  const key = attr.key as AstNode | undefined;
  if (!key) return undefined;
  if (!attr.directive)
    return key.type === 'VIdentifier' ? String(key.rawName ?? key.name) : undefined;
  if (key.name?.name !== 'bind') return undefined;
  const arg = key.argument as AstNode | null | undefined;
  return arg?.type === 'VIdentifier' ? String(arg.rawName ?? arg.name) : undefined;
}

/** "Foo.Bar" -> "Bar"; JSX names as written. */
function jsxTagName(name: AstNode | undefined): string {
  if (!name) return '';
  if (name.type === 'JSXIdentifier') return String(name.name);
  if (name.type === 'JSXMemberExpression') return jsxTagName(name.property as AstNode);
  if (name.type === 'JSXNamespacedName') return jsxTagName(name.name as AstNode);
  return '';
}

/** `document.title` or `window.document.title` as an assignment target. */
function isDocumentTitle(node: AstNode | undefined): boolean {
  if (node?.type !== 'MemberExpression' || propertyName(node.property as AstNode) !== 'title')
    return false;
  if (node.computed && node.property?.type !== 'Literal') return false;
  const obj = node.object as AstNode;
  if (obj.type === 'Identifier') return obj.name === 'document';
  return (
    obj.type === 'MemberExpression' &&
    propertyName(obj.property as AstNode) === 'document' &&
    obj.object?.type === 'Identifier' &&
    ['window', 'globalThis', 'self'].includes(String(obj.object.name))
  );
}

/**
 * Next.js `export const metadata = {…}`: sets a title when it has a `title` key. A value we can't
 * read (an imported object, a spread, a call) counts as setting one.
 */
function metadataSetsTitle(init: AstNode | undefined): boolean {
  if (!init) return false;
  let value = init;
  while (value.type === 'TSAsExpression' || value.type === 'TSSatisfiesExpression')
    value = value.expression as AstNode;
  if (value.type !== 'ObjectExpression') return true;
  const { keys, spread } = objectKeys(value);
  return spread || keys.has('title');
}

/** Exported names that set the title in Next.js (App Router) and route-module frameworks. */
function exportSignals(program: AstNode, push: (s: TitleSignal) => void): void {
  // Only a Program has a statement list here (a function's `body` is a single node).
  const body = Array.isArray(program.body) ? (program.body as AstNode[]) : [];
  for (const stmt of body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    const line = (stmt.loc?.start?.line as number | undefined) ?? 1;
    const decl = stmt.declaration as AstNode | undefined;
    if (decl?.type === 'VariableDeclaration')
      for (const d of (decl.declarations ?? []) as AstNode[]) {
        const name = d.id?.type === 'Identifier' ? String(d.id.name) : '';
        if (name === 'metadata' && metadataSetsTitle(d.init as AstNode | undefined))
          push({ kind: 'metadata', line });
        else if (name === 'generateMetadata') push({ kind: 'metadata', line });
        else if (name === 'meta' || name === 'head') push({ kind: 'route-module-meta', line });
      }
    if (decl?.type === 'FunctionDeclaration') {
      const name = String(decl.id?.name ?? '');
      if (name === 'generateMetadata') push({ kind: 'metadata', line });
      else if (name === 'meta' || name === 'head') push({ kind: 'route-module-meta', line });
    }
    // `export { metadata } from './shared'`, `export { generateMetadata }`: can't see the value.
    for (const spec of (stmt.specifiers ?? []) as AstNode[]) {
      const name = propertyName(spec.exported as AstNode);
      if (name === 'metadata' || name === 'generateMetadata') push({ kind: 'metadata', line });
    }
  }
}

/** Every title signal in a parsed module (script and, for Vue files, template). */
export function titleSignals(program: AstNode): TitleSignal[] {
  const out: TitleSignal[] = [];
  const push = (s: TitleSignal) => out.push(s);
  const lineOf = (n: AstNode) => (n.loc?.start?.line as number | undefined) ?? 1;
  exportSignals(program, push);
  walk(program, (n) => {
    switch (n.type) {
      case 'AssignmentExpression':
        if (isDocumentTitle(n.left as AstNode)) push({ kind: 'document.title', line: lineOf(n) });
        break;
      case 'JSXOpeningElement': {
        const tag = jsxTagName(n.name as AstNode);
        if (tag === 'title') push({ kind: 'title-element', line: lineOf(n) });
        else if (TITLE_COMPONENTS.has(tag)) push({ kind: 'title-component', line: lineOf(n) });
        else if (/^[A-Z]/.test(tag) && HEAD_LIKE.some((h) => tag.toLowerCase().includes(h))) {
          const hasTitleProp = ((n.attributes ?? []) as AstNode[]).some(
            (a) =>
              a.type === 'JSXAttribute' &&
              a.name?.type === 'JSXIdentifier' &&
              TITLE_PROPS.has(String(a.name.name)),
          );
          if (hasTitleProp) push({ kind: 'title-prop', line: lineOf(n) });
        }
        break;
      }
      case 'CallExpression': {
        const name = calleeName(n);
        if (name && isTitleCallName(name)) push({ kind: 'title-call', line: lineOf(n) });
        break;
      }
      case 'ClassDeclaration':
      case 'ClassExpression':
        // Angular: a custom TitleStrategy decides the title of every route.
        if (propertyName(n.superClass as AstNode) === 'TitleStrategy')
          push({ kind: 'title-strategy', line: lineOf(n) });
        break;
    }
    return true;
  });
  // Vue templates: <title>, unhead's <Title> components, and a title prop on a head-like component
  // (`<PageLayout title="Orders">`, `<seo-head :title="t">`).
  const template = program.templateBody as AstNode | undefined;
  if (template)
    walk(template, (n) => {
      if (n.type === 'VElement') {
        const raw = String(n.rawName ?? n.name ?? '');
        if (raw === 'title' || TITLE_COMPONENTS.has(raw))
          push({ kind: 'title-element', line: lineOf(n) });
        else if (
          isHeadLikeComponent(raw) &&
          ((n.startTag?.attributes ?? []) as AstNode[]).some((a) => {
            const name = vueAttrName(a);
            return name !== undefined && isTitleProp(name);
          })
        )
          push({ kind: 'title-prop', line: lineOf(n) });
      }
      return true;
    });
  return out.sort((a, b) => a.line - b.line);
}

/** True when anything in the module can set the title. */
export const setsTitle = (program: AstNode): boolean => titleSignals(program).length > 0;

/**
 * `x.meta.title`, `x.handle?.title`, `snapshot.data['title']`: the module reads a title that routes
 * store for something else to apply (Vue Router `meta`, React Router `handle`, Angular `data`).
 */
export function readsRouteTitle(program: AstNode): boolean {
  return some(program, (n) => {
    if (n.type !== 'MemberExpression') return false;
    if (n.computed && n.property?.type !== 'Literal') return false;
    if (propertyName(n.property as AstNode) !== 'title') return false;
    const obj = n.object as AstNode;
    if (obj.type !== 'MemberExpression') return false;
    if (obj.computed && obj.property?.type !== 'Literal') return false;
    return ['meta', 'handle', 'data'].includes(propertyName(obj.property as AstNode) ?? '');
  });
}

/** Router hooks that run on every navigation. */
const ROUTER_HOOKS = new Set(['beforeEach', 'afterEach', 'beforeResolve']);

/**
 * `router.afterEach((to) => { document.title = … })`: a Vue Router hook that sets the title on
 * every navigation.
 */
export function routerHookSetsTitle(program: AstNode): boolean {
  return some(program, (n) => {
    if (n.type !== 'CallExpression' || n.callee?.type !== 'MemberExpression') return false;
    if (!ROUTER_HOOKS.has(calleeName(n) ?? '')) return false;
    return ((n.arguments ?? []) as AstNode[]).some((arg) => titleSignals(arg).length > 0);
  });
}
