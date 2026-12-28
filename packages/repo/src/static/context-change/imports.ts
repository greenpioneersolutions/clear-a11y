/**
 * Handlers imported from the repo's own modules (#397 item 4): `onChange={goTo}` with
 * `import { goTo } from './nav'`. Resolves a relative specifier to a file inside the scanned repo,
 * reads it as text (never runs it) and indexes the functions it exports, so `handlerActions` can
 * follow the handler one module deep. A barrel file that re-exports the function
 * (`export { goTo } from './go'`, `export * from './go'`) is followed one step further.
 *
 * Only relative specifiers (`./`, `../`) are followed: never a bare package name, an absolute path,
 * a URL or anything under `node_modules`. The resolved file must stay inside the repo root after
 * symlinks are resolved (realpath), and is read through one file handle (open, fstat, read, close)
 * with a size limit, so it can't change between the checks and the read. At most `MAX_MODULES`
 * modules are read for one importing file. ESLint rules are synchronous, so this uses the
 * synchronous fs calls.
 *
 * The file access goes through a `ModuleReader`, so the resolution itself is pure and unit-tested
 * with an in-memory reader.
 */
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { AstNode } from '../element.js';
import { parseSource } from '../page-title/ast.js';
import {
  exportedFunctions,
  importBindings,
  indexFunctions,
  reExports,
  type FunctionIndex,
  type ImportResolver,
  type ImportedFunctions,
  type ReExports,
} from './handlers.js';

/** Largest module read (the repo layer's default `repo.maxFileBytes`). */
export const MAX_IMPORT_BYTES = 512 * 1024;
/** Most modules read for one importing file, barrels included. */
export const MAX_MODULES = 16;
/** How many re-exports are followed past the imported module: one (`lib/index.ts` -> `lib/go.ts`). */
const MAX_REEXPORT_HOPS = 1;
/** Longest specifier considered: real ones are short paths. */
const MAX_SPECIFIER = 300;
/** Extensions tried for a specifier written without one, in this order. */
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'] as const;

/**
 * Pure: true for a specifier that names a module of the repo itself by a relative path:
 * `./nav`, `../lib/region`, `./nav.js`. False for package names (`react-router-dom`, `@app/nav`),
 * absolute paths, URLs, paths through `node_modules`, bundler queries (`./x?raw`) and anything
 * over 300 characters.
 */
export function isLocalSpecifier(specifier: string): boolean {
  if (!specifier || specifier.length > MAX_SPECIFIER) return false;
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return false;
  for (let i = 0; i < specifier.length; i++) {
    const c = specifier.charCodeAt(i);
    // NUL and other control characters, `\`, `?`, `#` and `:` (URL schemes, Windows drives).
    if (c < 32 || c === 92 || c === 63 || c === 35 || c === 58) return false;
  }
  return !specifier.split('/').includes('node_modules');
}

/**
 * Pure: the paths a relative specifier may name, in the order a bundler tries them: the path with
 * each extension, then its `index` file. A specifier with an extension is tried as written, and a
 * `.js` or `.jsx` one also as the TypeScript file it is compiled from (`./nav.js` -> `nav.ts`).
 */
export function importCandidates(fromFile: string, specifier: string): string[] {
  const base = resolve(dirname(fromFile), specifier);
  const ext = EXTENSIONS.find((e) => base.endsWith(e));
  if (ext) {
    const stem = base.slice(0, -ext.length);
    if (ext === '.js') return [base, `${stem}.ts`, `${stem}.tsx`];
    if (ext === '.jsx') return [base, `${stem}.tsx`];
    return [base];
  }
  return [
    ...EXTENSIONS.map((e) => `${base}${e}`),
    ...EXTENSIONS.map((e) => join(base, `index${e}`)),
  ];
}

/**
 * Pure: the repo-relative POSIX path of `real` (already a real path) when it is inside `realRoot`
 * and not under `node_modules`; otherwise undefined (`../../etc/passwd`, a symlink out of the repo).
 */
export function insideRoot(realRoot: string, real: string): string | undefined {
  const rel = relative(realRoot, real);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) return undefined;
  const parts = rel.split(sep);
  if (parts.includes('..') || parts.includes('node_modules')) return undefined;
  return parts.join('/');
}

/** File access for import resolution: the real file system, or an in-memory one in tests. */
export interface ModuleReader {
  /** The real path (symlinks resolved), or undefined when nothing is there. */
  realpath(path: string): string | undefined;
  /** The text of a regular file no larger than `maxBytes`, else undefined. */
  read(realPath: string, maxBytes: number): string | undefined;
}

/** Reads a regular file through one handle, so the checks and the read see the same file. */
function readSmallSync(path: string, maxBytes: number): string | undefined {
  let fd: number | undefined;
  try {
    // O_NOFOLLOW: `path` is already a real path; a symlink swapped in since is refused.
    fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxBytes) return undefined;
    return readFileSync(fd, 'utf-8');
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined)
      try {
        closeSync(fd);
      } catch {
        // Already closed; nothing to do.
      }
  }
}

/** The real file system. */
export const fsModuleReader: ModuleReader = {
  realpath(path) {
    try {
      return realpathSync(path);
    } catch {
      return undefined;
    }
  },
  read: readSmallSync,
};

/** A local module read for its exports. */
export interface LocalModule {
  /** Repo-relative POSIX path. */
  file: string;
  /** Real absolute path, to resolve the module's own relative re-exports. */
  path: string;
  code: string;
}

/** Options for reading imported modules. */
export interface ImportOptions {
  /** Largest module read, in bytes. */
  maxBytes?: number;
  reader?: ModuleReader;
}

/**
 * Resolves and reads the module a relative import names: `fromFile` is the importing file
 * (absolute, or relative to `root`). Undefined when the specifier isn't local, no candidate file
 * exists, the file resolves (through `..` or a symlink) outside `root` or into `node_modules`, or
 * it is larger than `maxBytes`.
 */
export function readLocalImport(
  root: string,
  fromFile: string,
  specifier: string,
  { maxBytes = MAX_IMPORT_BYTES, reader = fsModuleReader }: ImportOptions = {},
): LocalModule | undefined {
  if (!isLocalSpecifier(specifier)) return undefined;
  const realRoot = reader.realpath(root);
  if (!realRoot) return undefined;
  const from = isAbsolute(fromFile) ? fromFile : join(root, fromFile);
  for (const candidate of importCandidates(from, specifier)) {
    const real = reader.realpath(candidate);
    if (!real) continue;
    const file = insideRoot(realRoot, real);
    if (!file) continue;
    const code = reader.read(real, maxBytes);
    if (code !== undefined) return { file, path: real, code };
  }
  return undefined;
}

/** One imported module, parsed: its functions, its exports and what it re-exports. */
interface ParsedModule {
  file: string;
  path: string;
  index: FunctionIndex;
  exports: FunctionIndex;
  reExports: ReExports;
}

/**
 * The import resolver for one file: looks a local name up among the file's imports from local
 * modules and returns the exported functions it stands for. Modules are read and parsed lazily,
 * once each (by real path), only when a handler names an import, and at most `MAX_MODULES` of
 * them. A name the module doesn't define but re-exports is followed one module further; a cycle
 * of re-exports ends there. Undefined when the file imports nothing from a local module.
 */
export function createImportResolver(
  root: string,
  fromFile: string,
  program: AstNode,
  options: ImportOptions = {},
): ImportResolver | undefined {
  const bindings = importBindings(program);
  if (![...bindings.values()].some((b) => isLocalSpecifier(b.source))) return undefined;
  // By real path, and by the path a specifier names (so the same import is never read twice).
  const parsed = new Map<string, ParsedModule | null>();
  const named = new Map<string, ParsedModule | null>();
  let reads = 0;
  const readModule = (from: string, specifier: string): ParsedModule | undefined => {
    if (reads >= MAX_MODULES) return undefined;
    reads++;
    const read = readLocalImport(root, from, specifier, options);
    if (!read) return undefined;
    const known = parsed.get(read.path);
    if (known !== undefined) return known ?? undefined;
    const ast = parseSource(read.file, read.code);
    let mod: ParsedModule | null = null;
    if (ast) {
      const index = indexFunctions(ast);
      mod = {
        file: read.file,
        path: read.path,
        index,
        exports: exportedFunctions(ast, index),
        reExports: reExports(ast),
      };
    }
    parsed.set(read.path, mod);
    return mod ?? undefined;
  };
  const moduleAt = (from: string, specifier: string): ParsedModule | undefined => {
    const key = resolve(dirname(from), specifier);
    const cached = named.get(key);
    if (cached !== undefined) return cached ?? undefined;
    const mod = readModule(from, specifier);
    named.set(key, mod ?? null);
    return mod;
  };
  const lookup = (
    mod: ParsedModule,
    name: string,
    hops: number,
    seen: ReadonlySet<string>,
  ): ImportedFunctions | undefined => {
    const functions = mod.exports.get(name);
    if (functions?.length) return { functions, index: mod.index, file: mod.file };
    if (hops >= MAX_REEXPORT_HOPS) return undefined;
    const next = new Set(seen).add(mod.path);
    const via = (specifier: string, as: string) => {
      const target = moduleAt(mod.path, specifier);
      return target && !next.has(target.path) ? lookup(target, as, hops + 1, next) : undefined;
    };
    const passed = mod.reExports.named.get(name);
    if (passed) return via(passed.source, passed.imported);
    // `export *` never passes on a default export.
    if (name === 'default') return undefined;
    for (const source of mod.reExports.star) {
      const found = via(source, name);
      if (found) return found;
    }
    return undefined;
  };
  // Each import is looked up once; handlers that name it again reuse the answer.
  const answers = new Map<string, ImportedFunctions | undefined>();
  return (name) => {
    if (answers.has(name)) return answers.get(name);
    const binding = bindings.get(name);
    let answer: ImportedFunctions | undefined;
    if (binding && isLocalSpecifier(binding.source)) {
      const from = isAbsolute(fromFile) ? fromFile : join(root, fromFile);
      const mod = moduleAt(from, binding.source);
      answer = mod ? lookup(mod, binding.imported, 0, new Set()) : undefined;
    }
    answers.set(name, answer);
    return answer;
  };
}
