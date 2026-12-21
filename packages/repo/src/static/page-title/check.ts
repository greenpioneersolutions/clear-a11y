import { constants as fsConstants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import type { RepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import { listSourceFiles } from '../../detect/files.js';
import type { AstNode } from '../element.js';
import type { LintMessage } from '../lint.js';
import { findDocumentShell, listHtmlFiles, positionAt } from '../page-language/templates.js';
import {
  importBindings,
  importSpecifiers,
  importsFrom,
  parseSource,
  position,
  SCRIPT_EXTENSIONS,
  topLevelNames,
} from './ast.js';
import { readsRouteTitle, routerHookSetsTitle, titleSignals } from './evidence.js';
import {
  ROUTE_TITLE_RULE,
  routeTitleMessage,
  type RouteTitleFramework,
  type RouteTitleReason,
} from './message.js';
import { resolveImport } from './resolve.js';
import {
  DEFAULT_TITLE_RULE,
  defaultTitleMessage,
  defaultTitleSource,
  findTemplateTitle,
} from './template.js';
import {
  nextAppRoute,
  nextLayoutChain,
  nextPagesRoute,
  ROUTER_PACKAGES,
  routeTrees,
  type RouteNode,
  type RouterKind,
} from './routes.js';

/**
 * Route files that never set a page title (WCAG 2.4.2, #203 lead 1). A repo-wide pass next to the
 * lint layer: whether a route has a title depends on other files (its layouts, the components it
 * imports, the router's hooks), which a per-file lint rule can't see.
 *
 * Every finding is `needs-review`: a title can still come from somewhere source doesn't show. The
 * check follows what it can and stays quiet when anything it follows could set a title.
 */

/** What the check reads. `analyzeRouteTitles` never touches the disk, so tests pass this in memory. */
export interface RouteTitleSource {
  /** Repo-relative POSIX paths of the source files the check may read. */
  files: readonly string[];
  /** File contents; also asked for files outside `files` (`next.config.*`). */
  read(file: string): Promise<string | undefined>;
  /** Package directories ("." for the root) and the names of their dependencies. */
  packages: ReadonlyArray<{ dir: string; dependencies: ReadonlySet<string> }>;
  /**
   * HTML documents to check for a template's default `<title>` (`index.html`, `public/index.html`),
   * repo-relative. Paths that don't exist are allowed (`read` returns undefined).
   */
  documents?: readonly string[];
  /**
   * Files findings may be reported in (default: all). Everything in `files` is still read for
   * titles, so a narrowed scan (`repo.include`) still sees the layouts and hooks outside it.
   */
  reportable?: (file: string) => boolean;
}

export interface RouteTitleResult {
  messages: LintMessage[];
  /** Files that define routes (route tables, Next.js pages), repo-relative and sorted. */
  files: string[];
}

interface Inherited {
  /** A parent route, its component or its layout can set the title. */
  covered: boolean;
  /** A parent route keeps a title for app code to apply (Vue Router merges `meta`). */
  stored: boolean;
}

interface RouterFile {
  file: string;
  kind: RouterKind;
  code: string;
  ast: AstNode;
  trees: RouteNode[];
}

/** Package-wide title handling for one router. */
interface RouterGlobals {
  /** Something sets the title for every route (Angular TitleStrategy, a Vue hook not reading meta). */
  all: boolean;
  /** Something copies a stored route title (`meta.title`, `data.title`, `handle.title`) to the title. */
  applier: boolean;
}

const join2 = (dir: string, name: string) => (dir === '.' ? name : `${dir}/${name}`);
const hasTitleText = (code: string) => /title|useHead|useSeoMeta|useMeta/i.test(code);

/** The source line at `line`, trimmed and cut to 200 characters. */
function lineText(code: string, line: number): string {
  let start = 0;
  for (let i = 1; i < line; i++) {
    const next = code.indexOf('\n', start);
    if (next < 0) return '';
    start = next + 1;
  }
  const end = code.indexOf('\n', start);
  const text = code.slice(start, end < 0 ? undefined : end).trim();
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/** A child route's full path: `orders` under `/account` -> `/account/orders`. */
function joinPath(parent: string | undefined, path: string | undefined): string | undefined {
  if (path === undefined) return parent;
  if (path.startsWith('/') || parent === undefined) return path;
  const base = parent.endsWith('/') ? parent.slice(0, -1) : parent;
  return path === '' ? parent : `${base}/${path}`;
}

class Project {
  readonly fileSet: ReadonlySet<string>;
  readonly byDir = new Map<string, string[]>();
  private readonly codes = new Map<string, Promise<string | undefined>>();
  private readonly asts = new Map<string, Promise<AstNode | undefined>>();
  private readonly local = new Map<string, Promise<boolean>>();
  private readonly closures = new Map<string, Promise<boolean>>();
  private readonly packageDirs: string[];

  constructor(private readonly src: RouteTitleSource) {
    this.fileSet = new Set(src.files);
    for (const f of src.files) {
      const dir = posix.dirname(f);
      const list = this.byDir.get(dir) ?? [];
      list.push(f);
      this.byDir.set(dir, list);
    }
    this.packageDirs = src.packages.map((p) => p.dir).sort((a, b) => b.length - a.length);
  }

  code(file: string): Promise<string | undefined> {
    let p = this.codes.get(file);
    if (!p) {
      p = this.src.read(file).catch(() => undefined);
      this.codes.set(file, p);
    }
    return p;
  }

  ast(file: string): Promise<AstNode | undefined> {
    let p = this.asts.get(file);
    if (!p) {
      p = this.code(file).then((c) => (c === undefined ? undefined : parseSource(file, c)));
      this.asts.set(file, p);
    }
    return p;
  }

  /** The package a file belongs to: the deepest package directory containing it. */
  packageOf(file: string): string {
    return this.packageDirs.find((d) => d === '.' || file.startsWith(`${d}/`)) ?? '.';
  }

  filesOf(pkg: string): string[] {
    return this.src.files.filter((f) => this.packageOf(f) === pkg);
  }

  /** The file itself can set the title. Unparseable files count as setting one (we can't tell). */
  setsLocally(file: string): Promise<boolean> {
    let p = this.local.get(file);
    if (!p) {
      p = this.ast(file).then((ast) => (ast ? titleSignals(ast).length > 0 : true));
      this.local.set(file, p);
    }
    return p;
  }

  async imports(file: string): Promise<string[]> {
    const ast = await this.ast(file);
    if (!ast) return [];
    const pkg = this.packageOf(file);
    return importSpecifiers(ast)
      .map((s) => resolveImport(file, s, this.fileSet, pkg))
      .filter((f): f is string => !!f);
  }

  resolve(from: string, specifier: string): string | undefined {
    return resolveImport(from, specifier, this.fileSet, this.packageOf(from));
  }

  /**
   * The file or anything it imports, however deep (within the repo's source), can set the title.
   * Files in `exclude` are not followed.
   */
  async closureSets(file: string, exclude: ReadonlySet<string> = new Set()): Promise<boolean> {
    const key = exclude.size ? undefined : file;
    if (key) {
      const cached = this.closures.get(key);
      if (cached) return cached;
    }
    const run = (async () => {
      const seen = new Set<string>([file]);
      const queue = [file];
      while (queue.length) {
        const f = queue.shift() as string;
        if (await this.setsLocally(f)) return true;
        for (const next of await this.imports(f))
          if (!seen.has(next) && !exclude.has(next)) {
            seen.add(next);
            queue.push(next);
          }
      }
      return false;
    })();
    if (key) this.closures.set(key, run);
    return run;
  }

  /**
   * Files that import `file`, up to two levels up (`main.tsx` rendering `<App />`), set the title
   * themselves. Only their own code counts: their imports include the routes' components.
   */
  async importersSet(file: string): Promise<boolean> {
    const pkg = this.packageOf(file);
    const candidates = this.filesOf(pkg).filter((f) => f !== file);
    let level = new Set([file]);
    const seen = new Set([file]);
    for (let depth = 0; depth < 2 && level.size; depth++) {
      const next = new Set<string>();
      const needles = [...level].map((f) => {
        const stem = posix.basename(f).replace(/\.[^.]+$/, '');
        return stem === 'index' ? posix.basename(posix.dirname(f)) : stem;
      });
      for (const c of candidates) {
        if (seen.has(c)) continue;
        const code = await this.code(c);
        if (!code || !needles.some((n) => code.includes(n))) continue;
        const imports = await this.imports(c);
        if (!imports.some((i) => level.has(i))) continue;
        seen.add(c);
        if (await this.setsLocally(c)) return true;
        next.add(c);
      }
      level = next;
    }
    return false;
  }
}

/** Where to report a Next.js page: its default export, else the top of the file. */
async function pageMessage(
  project: Project,
  file: string,
  framework: RouteTitleFramework,
  route: string,
): Promise<LintMessage> {
  const ast = await project.ast(file);
  const code = (await project.code(file)) ?? '';
  const decl = ((ast?.body ?? []) as AstNode[]).find((s) => s.type === 'ExportDefaultDeclaration');
  const pos = decl ? position(decl) : { line: 1, column: 1 };
  const inner = decl?.declaration as AstNode | undefined;
  const component =
    inner?.id?.name !== undefined
      ? String(inner.id.name)
      : inner?.type === 'Identifier'
        ? String(inner.name)
        : undefined;
  const snippet = lineText(code, pos.line);
  return {
    file,
    lintRuleId: ROUTE_TITLE_RULE,
    ...pos,
    message: routeTitleMessage(framework, route),
    ...(component ? { component } : {}),
    ...(snippet ? { snippet } : {}),
  };
}

/** Next.js App Router and Pages Router pages of one package. */
async function checkNext(project: Project, pkg: string, out: RouteTitleResult): Promise<void> {
  const files = project.filesOf(pkg);
  for (const appDir of [join2(pkg, 'app'), join2(pkg, 'src/app')]) {
    for (const file of files) {
      const route = nextAppRoute(file, appDir);
      if (route === undefined) continue;
      out.files.push(file);
      if (await project.closureSets(file)) continue;
      let covered = false;
      for (const layout of nextLayoutChain(file, appDir, project.byDir))
        if (await project.closureSets(layout)) {
          covered = true;
          break;
        }
      if (!covered) out.messages.push(await pageMessage(project, file, 'next-app', route));
    }
  }

  // A custom pageExtensions (`page.tsx`) makes other files in pages/ not pages: skip the Pages Router.
  for (const name of ['next.config.js', 'next.config.mjs', 'next.config.ts', 'next.config.cjs']) {
    const config = await project.code(join2(pkg, name));
    if (config?.includes('pageExtensions')) return;
  }
  for (const pagesDir of [join2(pkg, 'pages'), join2(pkg, 'src/pages')]) {
    const pages = files.filter((f) => nextPagesRoute(f, pagesDir) !== undefined);
    if (!pages.length) continue;
    // _app wraps every page, and a <title> in _document's <Head> applies to every page.
    let shared = false;
    for (const f of project.byDir.get(pagesDir) ?? [])
      if (/^_(app|document)\./.test(posix.basename(f)) && (await project.closureSets(f))) {
        shared = true;
        break;
      }
    out.files.push(...pages);
    if (shared) continue;
    for (const file of pages) {
      if (await project.closureSets(file)) continue;
      out.messages.push(
        await pageMessage(project, file, 'next-pages', nextPagesRoute(file, pagesDir) as string),
      );
    }
  }
}

/** Package-wide title handling for a router, from files that mention a title. */
async function routerGlobals(
  project: Project,
  pkg: string,
  kind: RouterKind,
): Promise<RouterGlobals> {
  const g: RouterGlobals = { all: false, applier: false };
  for (const file of project.filesOf(pkg)) {
    const code = await project.code(file);
    if (!code || !hasTitleText(code)) continue;
    const ast = await project.ast(file);
    if (!ast) continue;
    const signals = titleSignals(ast);
    if (!signals.length) continue;
    const reads = readsRouteTitle(ast);
    if (kind === 'angular') {
      // A custom TitleStrategy, or code that sets the title from the routes' data.
      if (signals.some((s) => s.kind === 'title-strategy') || reads) g.all = true;
    } else if (kind === 'vue-router') {
      const hook = routerHookSetsTitle(ast);
      if (hook && !reads) g.all = true;
      if (reads) g.applier = true;
    } else if (reads) g.applier = true;
  }
  return g;
}

interface Walk {
  router: RouterFile;
  globals: RouterGlobals;
  bindings: Map<string, string>;
  locals: Set<string>;
  /** Child route modules found on the way, with what they inherit. */
  links: Map<string, Inherited>;
  report: boolean;
  out: RouteTitleResult;
}

/** The files a route's components live in; `undefined` when none of them can be traced. */
function targetFiles(project: Project, w: Walk, node: RouteNode): string[] | undefined {
  const files: string[] = [];
  for (const t of node.targets) {
    if (t.specifier) {
      const f = project.resolve(w.router.file, t.specifier);
      if (f) files.push(f);
    } else if (t.name) {
      const spec = w.bindings.get(t.name);
      if (spec) {
        const f = project.resolve(w.router.file, spec);
        if (f) files.push(f);
      } else if (w.locals.has(t.name)) files.push(w.router.file);
    }
  }
  return files.length ? [...new Set(files)] : undefined;
}

function addLink(links: Map<string, Inherited>, file: string, state: Inherited): void {
  const prev = links.get(file);
  links.set(file, {
    covered: (prev?.covered ?? false) || state.covered,
    stored: (prev?.stored ?? false) || state.stored,
  });
}

async function walkRoute(
  project: Project,
  w: Walk,
  node: RouteNode,
  inherited: Inherited,
  parentPath: string | undefined,
): Promise<void> {
  const kind = w.router.kind;
  const path = joinPath(parentPath, node.path);
  if (node.redirect && !node.children.length) return;
  const files = targetFiles(project, w, node);
  let selfCovers = false;
  for (const f of files ?? []) {
    const sets = f === w.router.file ? await project.setsLocally(f) : await project.closureSets(f);
    if (sets) {
      selfCovers = true;
      break;
    }
  }
  const stored = inherited.stored || node.storedTitle;
  const covered =
    inherited.covered ||
    selfCovers ||
    w.globals.all ||
    node.ownTitle ||
    // React Router `handle` and Angular `data` titles are applied by code the check may not see.
    (kind !== 'vue-router' && node.storedTitle) ||
    (kind === 'vue-router' && stored && w.globals.applier);

  const isPage = !node.redirect && (node.targets.length > 0 || node.opaque);
  const leaf = !node.children.length && !node.childrenFrom;
  if (w.report && isPage && (leaf || node.index) && files && !covered) {
    const reason: RouteTitleReason =
      kind === 'vue-router' && stored ? 'stored-not-applied' : 'none';
    const label = path ?? (node.index ? '(index)' : '(no path)');
    const component = node.targets.find((t) => t.name)?.name;
    w.out.messages.push({
      file: w.router.file,
      lintRuleId: ROUTE_TITLE_RULE,
      line: node.line,
      column: node.column,
      message: routeTitleMessage(kind, label || '/', reason),
      ...(component ? { component } : {}),
      snippet: node.snippet,
    });
  }

  const state: Inherited = { covered, stored };
  const from = node.childrenFrom;
  if (from) {
    const spec = from.specifier ?? (from.name ? w.bindings.get(from.name) : undefined);
    const target = spec ? project.resolve(w.router.file, spec) : undefined;
    if (target) {
      addLink(w.links, target, state);
      // An NgModule loaded lazily keeps its routes in a routing module it imports.
      for (const f of await project.imports(target)) addLink(w.links, f, state);
    }
  }
  for (const child of node.children) await walkRoute(project, w, child, state, path);
}

/** Every file of a router file's routes' components (and child route modules), for exclusion. */
function allTargets(
  project: Project,
  w: Walk,
  nodes: readonly RouteNode[],
  into: Set<string>,
): void {
  for (const n of nodes) {
    for (const f of targetFiles(project, w, n) ?? []) if (f !== w.router.file) into.add(f);
    const spec = n.childrenFrom?.specifier;
    const t = spec ? project.resolve(w.router.file, spec) : undefined;
    if (t) into.add(t);
    allTargets(project, w, n.children, into);
  }
}

async function checkRouters(project: Project, out: RouteTitleResult): Promise<void> {
  const routers: RouterFile[] = [];
  for (const file of project.fileSet) {
    const code = await project.code(file);
    if (!code) continue;
    const kinds = (Object.keys(ROUTER_PACKAGES) as RouterKind[]).filter((k) =>
      ROUTER_PACKAGES[k].some((p) => code.includes(p)),
    );
    if (!kinds.length) continue;
    const ast = await project.ast(file);
    if (!ast) continue;
    for (const kind of kinds) {
      if (!importsFrom(ast, ROUTER_PACKAGES[kind])) continue;
      const trees = routeTrees(ast, kind, code);
      if (trees.length) routers.push({ file, kind, code, ast, trees });
    }
  }
  if (!routers.length) return;
  out.files.push(...new Set(routers.map((r) => r.file)));

  const globals = new Map<string, RouterGlobals>();
  const shared = new Map<string, boolean>();
  const prepared = [];
  for (const router of routers) {
    const pkg = project.packageOf(router.file);
    const gKey = `${pkg}|${router.kind}`;
    if (!globals.has(gKey)) globals.set(gKey, await routerGlobals(project, pkg, router.kind));
    const base: Omit<Walk, 'links' | 'report' | 'out'> = {
      router,
      globals: globals.get(gKey) as RouterGlobals,
      bindings: importBindings(router.ast),
      locals: topLevelNames(router.ast),
    };
    // Title handling around the route table: in the router file, the files it imports other than
    // the routes' components, and the files that render it.
    const exclude = new Set<string>();
    allTargets(project, { ...base, links: new Map(), report: false, out }, router.trees, exclude);
    const sKey = router.file;
    if (!shared.has(sKey))
      shared.set(
        sKey,
        (await project.closureSets(router.file, exclude)) ||
          (await project.importersSet(router.file)),
      );
    prepared.push(base);
  }

  // Child route modules inherit from the route that loads them; repeat until that settles.
  let inheritedBy = new Map<string, Inherited>();
  for (let round = 0; round < 5; round++) {
    const links = new Map<string, Inherited>();
    for (const base of prepared) {
      const w: Walk = { ...base, links, report: false, out };
      const start = inheritedBy.get(base.router.file) ?? { covered: false, stored: false };
      const covered = start.covered || (shared.get(base.router.file) ?? false);
      for (const tree of base.router.trees)
        await walkRoute(project, w, tree, { covered, stored: start.stored }, undefined);
    }
    const same =
      links.size === inheritedBy.size &&
      [...links].every(([k, v]) => {
        const o = inheritedBy.get(k);
        return o?.covered === v.covered && o?.stored === v.stored;
      });
    inheritedBy = links;
    if (same) break;
  }
  for (const base of prepared) {
    const w: Walk = { ...base, links: new Map(), report: true, out };
    const start = inheritedBy.get(base.router.file) ?? { covered: false, stored: false };
    const covered = start.covered || (shared.get(base.router.file) ?? false);
    for (const tree of base.router.trees)
      await walkRoute(project, w, tree, { covered, stored: start.stored }, undefined);
  }
}

/** Project names in a package's `angular.json`, or none. */
async function angularProjects(project: Project, pkg: string): Promise<string[]> {
  const text = await project.code(join2(pkg, 'angular.json'));
  if (!text) return [];
  try {
    const json = JSON.parse(text) as { projects?: Record<string, unknown> };
    return json.projects && typeof json.projects === 'object' ? Object.keys(json.projects) : [];
  } catch {
    return [];
  }
}

/**
 * HTML templates that keep a default `<title>` ("Vite App", "React App", "Document"), in packages
 * where no script sets a title: then every page of the app shows that title.
 */
async function checkTemplateTitles(
  project: Project,
  documents: readonly string[],
  out: RouteTitleResult,
): Promise<void> {
  const covered = new Map<string, boolean>();
  for (const file of documents) {
    const code = await project.code(file);
    if (!code || !findDocumentShell(code)) continue;
    const title = findTemplateTitle(code);
    if (!title || title.templated) continue;
    const pkg = project.packageOf(file);
    const source = defaultTitleSource(title.text, await angularProjects(project, pkg));
    if (!source) continue;
    if (!covered.has(pkg)) {
      let sets = false;
      for (const f of project.filesOf(pkg)) {
        const text = await project.code(f);
        if (text && hasTitleText(text) && (await project.setsLocally(f))) {
          sets = true;
          break;
        }
      }
      covered.set(pkg, sets);
    }
    if (covered.get(pkg)) continue;
    const pos = positionAt(code, title.offset);
    out.messages.push({
      file,
      lintRuleId: DEFAULT_TITLE_RULE,
      ...pos,
      message: defaultTitleMessage(title.text, source),
      snippet: lineText(code, pos.line),
    });
    out.files.push(file);
  }
}

/** The route-title check over source given in memory. Never touches the disk. */
export async function analyzeRouteTitles(src: RouteTitleSource): Promise<RouteTitleResult> {
  const project = new Project(src);
  const out: RouteTitleResult = { messages: [], files: [] };
  for (const pkg of src.packages)
    if (pkg.dependencies.has('next')) await checkNext(project, pkg.dir, out);
  await checkRouters(project, out);
  await checkTemplateTitles(project, src.documents ?? [], out);
  const keep = src.reportable ?? (() => true);
  out.messages = out.messages.filter((m) => keep(m.file));
  out.files = [...new Set(out.files)].filter(keep).sort();
  return out;
}

/** `./src/app/` -> `src/app`; "." for the repo root. A loop, not a regex, for trailing slashes. */
function normalizeDir(dir: string): string {
  let d = dir.replace(/\\/g, '/');
  while (d.startsWith('./')) d = d.slice(2);
  let end = d.length;
  while (end > 0 && d.charCodeAt(end - 1) === 47) end--;
  return d.slice(0, end) || '.';
}

/** True when `file` is inside one of `dirs` (repo-relative). */
export function insideDirs(file: string, dirs: readonly string[]): boolean {
  return dirs.some((raw) => {
    const d = normalizeDir(raw);
    return d === '.' || file === d || file.startsWith(`${d}/`);
  });
}

/** Names of a package's dependencies (all kinds), from its package.json; empty when unreadable. */
export async function readDependencies(root: string, dir: string): Promise<Set<string>> {
  try {
    const json = JSON.parse(await readFile(join(root, dir, 'package.json'), 'utf-8')) as Record<
      string,
      unknown
    >;
    const names = new Set<string>();
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const deps = json[field];
      if (deps && typeof deps === 'object') for (const n of Object.keys(deps)) names.add(n);
    }
    return names;
  } catch {
    return new Set();
  }
}

/**
 * Runs the route-title check on a repo on disk. Reads source files as text, within the same
 * folders and limits as the lint layer (`repo.include`, `repo.exclude`, `repo.maxFiles`,
 * `repo.maxFileBytes`), and never runs repo code.
 */
export async function checkRouteTitles(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<RouteTitleResult> {
  // A narrowed scan (`repo.include`, the GitHub Action's changed folders) still reads the detected
  // source folders for titles, so a layout outside the changed folder still counts; it only reports
  // inside the included folders.
  const include = config.include;
  const dirs = include ? [...new Set([...detection.sourceDirs, ...include])] : detection.sourceDirs;
  const listed = await listSourceFiles(root, dirs, {
    extensions: SCRIPT_EXTENSIONS,
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    maxFileBytes: config.maxFileBytes,
  });
  const packages = await Promise.all(
    detection.packages.map(async (dir) => ({
      dir,
      dependencies: await readDependencies(root, dir),
    })),
  );
  return analyzeRouteTitles({
    files: listed.files,
    documents: await listHtmlFiles(root, detection, config),
    packages,
    ...(include ? { reportable: (file: string) => insideDirs(file, include) } : {}),
    async read(file) {
      if (file.split('/').includes('..')) return undefined;
      // Open once without following links (they could point outside the repo), then check and
      // read through the same handle, so the file can't change between the check and the read.
      const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
      const handle = await open(join(root, file), flags).catch(() => undefined);
      if (!handle) return undefined;
      try {
        const info = await handle.stat();
        // Never read folders, devices or oversized files.
        if (!info.isFile() || info.size > config.maxFileBytes) return undefined;
        return await handle.readFile('utf-8');
      } catch {
        return undefined;
      } finally {
        await handle.close();
      }
    },
  });
}
