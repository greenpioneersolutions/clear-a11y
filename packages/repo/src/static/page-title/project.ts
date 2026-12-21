import { posix } from 'node:path';
import type { AstNode } from '../element.js';
import type { LintMessage } from '../lint.js';
import { importSpecifiers, parseSource, position } from './ast.js';
import { titleSignals } from './evidence.js';
import {
  ROUTE_TITLE_RULE,
  routeTitleMessage,
  type RouteTitleFramework,
  type RouteTitleReason,
} from './message.js';
import { resolveImport } from './resolve.js';
import { readSvelte, svelteImports, svelteSetsTitle, type SvelteFile } from './svelte.js';

/**
 * The source the route-title check reads, with parse results, title answers and import graphs
 * cached per file. Shared by the route-table check (`check.ts`) and the file-based routers
 * (`file-routers.ts`).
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

export const join2 = (dir: string, name: string) => (dir === '.' ? name : `${dir}/${name}`);
export const hasTitleText = (code: string) => /title|useHead|useSeoMeta|useMeta/i.test(code);

/** The source line at `line`, trimmed and cut to 200 characters. */
export function lineText(code: string, line: number): string {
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
export function joinPath(parent: string | undefined, path: string | undefined): string | undefined {
  if (path === undefined) return parent;
  if (path.startsWith('/') || parent === undefined) return path;
  const base = parent.endsWith('/') ? parent.slice(0, -1) : parent;
  return path === '' ? parent : `${base}/${path}`;
}

export class Project {
  readonly fileSet: ReadonlySet<string>;
  readonly byDir = new Map<string, string[]>();
  private readonly codes = new Map<string, Promise<string | undefined>>();
  private readonly asts = new Map<string, Promise<AstNode | undefined>>();
  private readonly local = new Map<string, Promise<boolean>>();
  private readonly closures = new Map<string, Promise<boolean>>();
  private readonly svelteFiles = new Map<string, Promise<SvelteFile | undefined>>();
  private readonly packageDirs: string[];
  /**
   * Files a framework makes available without an import (Nuxt's auto-imported components and
   * composables), by package. Set before any closure of the package's files is computed.
   */
  readonly autoImports = new Map<string, (file: string) => Promise<string[]>>();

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

  /** A Svelte component's scripts and markup, read by hand (`svelte.ts`). */
  svelte(file: string): Promise<SvelteFile | undefined> {
    let p = this.svelteFiles.get(file);
    if (!p) {
      p = this.code(file).then((c) => (c === undefined ? undefined : readSvelte(file, c)));
      this.svelteFiles.set(file, p);
    }
    return p;
  }

  /** The file itself can set the title. Unparseable files count as setting one (we can't tell). */
  setsLocally(file: string): Promise<boolean> {
    let p = this.local.get(file);
    if (!p) {
      p = file.endsWith('.svelte')
        ? this.svelte(file).then((sv) => (sv ? svelteSetsTitle(sv) : true))
        : this.ast(file).then((ast) => (ast ? titleSignals(ast).length > 0 : true));
      this.local.set(file, p);
    }
    return p;
  }

  async imports(file: string): Promise<string[]> {
    const pkg = this.packageOf(file);
    let specifiers: string[];
    if (file.endsWith('.svelte')) {
      const sv = await this.svelte(file);
      specifiers = sv ? svelteImports(sv) : [];
    } else {
      const ast = await this.ast(file);
      if (!ast) return [];
      specifiers = importSpecifiers(ast);
    }
    const resolved = specifiers
      .map((s) => resolveImport(file, s, this.fileSet, pkg))
      .filter((f): f is string => !!f);
    const auto = this.autoImports.get(pkg);
    return auto ? [...new Set([...resolved, ...(await auto(file))])] : resolved;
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

/**
 * Where to report a page file (Next.js, Nuxt, SvelteKit, a route module): its default export,
 * else the top of the file.
 */
export async function pageMessage(
  project: Project,
  file: string,
  framework: RouteTitleFramework,
  route: string,
  reason: RouteTitleReason = 'none',
): Promise<LintMessage> {
  const ast = file.endsWith('.svelte') ? undefined : await project.ast(file);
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
    message: routeTitleMessage(framework, route, reason),
    ...(component ? { component } : {}),
    ...(snippet ? { snippet } : {}),
  };
}
