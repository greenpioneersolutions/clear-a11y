import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Finding, SourceLocation } from '@clear-a11y/core';
import { listSourceFiles } from '../detect/files.js';

export interface TestIdOptions {
  /** Glob patterns to skip, like `repo.exclude`. */
  exclude?: readonly string[];
  /** Upper limit on files read. */
  maxFiles?: number;
}

/** One literal `testID` / `nativeID` attribute found in a source file. */
export interface TestIdOccurrence {
  id: string;
  /** 1-based line of the attribute. */
  line: number;
  /** Nearest preceding component declaration, when there is one (best effort). */
  component?: string;
}

/** Files that can hold React Native JSX (and `.ts` files that build elements). */
const EXTENSIONS = ['js', 'jsx', 'ts', 'tsx'];
const DEFAULT_MAX_FILES = 5000;

/**
 * `testID="x"`, `testID='x'`, `testID={'x'}`, `testID={"x"}`, `testID={`x`}` and the same for
 * `nativeID`. The lookbehind skips member access (`props.testID = "x"`) and longer names
 * (`mytestID`); requiring a quote or `{` after `=` skips comparisons (`testID === "x"`), and
 * object keys (`testID: "x"`) have no `=`. Template literals with `${…}` are computed: skipped.
 */
const ID_ATTRIBUTE =
  /(?<![\w$.-])(?:testID|nativeID)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|\{\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`$\n]*)`)\s*\})/g;

/** `function Foo`, `function* Foo`, `class Foo`, `const Foo =`, `const Foo: Type =` (also let / var). */
const DECLARATION =
  /\b(?:function(?:\s*\*\s*|\s+)([A-Za-z_$][\w$]*)|class\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]*)?=)/g;

/** PascalCase, and not an all-caps constant such as `ITEMS` (a single capital letter is fine). */
const isComponentName = (name: string): boolean =>
  /^[A-Z][A-Za-z0-9]*$/.test(name) && (name.length === 1 || /[a-z]/.test(name));

/** Component declarations in `code`, in order, with the index where each starts. */
function componentDeclarations(code: string): Array<{ index: number; name: string }> {
  const out: Array<{ index: number; name: string }> = [];
  for (const m of code.matchAll(DECLARATION)) {
    const name = m[1] ?? m[2] ?? m[3];
    if (name !== undefined && isComponentName(name)) out.push({ index: m.index, name });
  }
  return out;
}

/**
 * Literal `testID` / `nativeID` attributes in one file's source, in order. Pure: a regex scan, not
 * a parse, so it works on any JS/TS flavour and never fails; computed and empty values are skipped.
 */
export function findTestIds(code: string): TestIdOccurrence[] {
  const declarations = componentDeclarations(code);
  const out: TestIdOccurrence[] = [];
  let line = 1;
  let scanned = 0;
  let next = 0;
  let component: string | undefined;
  for (const m of code.matchAll(ID_ATTRIBUTE)) {
    for (let i = scanned; i < m.index; i++) if (code.charCodeAt(i) === 10) line++;
    scanned = m.index;
    for (; next < declarations.length; next++) {
      const declaration = declarations[next];
      if (!declaration || declaration.index >= m.index) break;
      component = declaration.name;
    }
    const id = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
    if (!id.trim()) continue;
    out.push({ id, line, ...(component ? { component } : {}) });
  }
  return out;
}

/**
 * Maps React Native `testID` (and `nativeID`) values to the file and line that set them, from
 * literal JSX attributes in .js/.jsx/.ts/.tsx files. Ids set more than once are left out
 * (ambiguous). Reads files only (never runs repo code); skips dependencies, build output,
 * dot-directories, tests and the `exclude` globs.
 */
export async function mapTestIds(
  root: string,
  options: TestIdOptions = {},
): Promise<Map<string, SourceLocation>> {
  const listed = await listSourceFiles(root, ['.'], {
    extensions: EXTENSIONS,
    exclude: options.exclude,
    maxFiles: options.maxFiles ?? DEFAULT_MAX_FILES,
  });
  const ids = new Map<string, SourceLocation>();
  const ambiguous = new Set<string>();
  for (const file of listed.files) {
    const code = await readFile(join(root, file), 'utf-8').catch(() => undefined);
    if (code === undefined) continue;
    for (const hit of findTestIds(code)) {
      if (ids.has(hit.id)) {
        ambiguous.add(hit.id);
        continue;
      }
      ids.set(hit.id, {
        file,
        line: hit.line,
        ...(hit.component ? { component: hit.component } : {}),
      });
    }
  }
  for (const id of ambiguous) ids.delete(id);
  return ids;
}

/** `id=<testID>`: the selector native findings use for an element with a developer id. */
const ID_SELECTOR = /^id=(.+)$/s;

/**
 * Adds `source` to native findings whose selector is `id=<testID>` and whose id is in `ids`.
 * Findings that already have a source are kept as they are.
 */
export function mapNativeFindingsToSource(
  findings: readonly Finding[],
  ids: ReadonlyMap<string, SourceLocation>,
): Finding[] {
  return findings.map((f) => {
    if (f.source) return f;
    const id = ID_SELECTOR.exec(f.target.selector)?.[1];
    const source = id === undefined ? undefined : ids.get(id);
    return source ? { ...f, source: { ...source } } : f;
  });
}
