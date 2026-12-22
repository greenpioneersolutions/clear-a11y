/**
 * Lints `.svelte` files with the Svelte compiler's own accessibility warnings.
 *
 * `svelte` is an optional peer dependency of @clear-a11y/repo: the compiler is imported from this
 * package's own resolution (wherever `svelte` is installed next to @clear-a11y/repo), never from
 * the scanned repo. The compiler only parses and analyses the text; nothing in the file runs, and
 * the repo's `svelte.config.js` (preprocessors, `warningFilter`) is never read.
 */
import { basename } from 'node:path';
import type { AstNode } from '../element.js';
import type { LintFileResult, LintMessage } from '../lint.js';
import { cleanSvelteMessage, normalizeSvelteCode, svelteRuleId } from './codes.js';
import { fromSvelteElement, startTagEnd, svelteElementAt } from './element.js';
import { prepareSvelteSource, type ScriptMode } from './source.js';
import { stripTypes } from './strip-types.js';

/** One compiler warning, as Svelte 4 and 5 both return it (line 1-based, column 0-based). */
export interface SvelteWarning {
  code: string;
  message: string;
  start?: { line: number; column: number; character?: number };
}

/** The parts of `svelte/compiler` we use; the same in Svelte 4 and 5. */
export interface SvelteCompiler {
  VERSION: string;
  compile(source: string, options: Record<string, unknown>): { warnings: SvelteWarning[] };
  parse(source: string, options?: Record<string, unknown>): unknown;
}

export type LoadedSvelte = { ok: true; compiler: SvelteCompiler } | { ok: false; reason: string };

/**
 * Not a literal in `import()`, so bundlers (the GitHub Action's esbuild bundle) leave it to Node at
 * run time instead of inlining svelte: it is resolved from this module's location, like any import.
 */
const SVELTE_COMPILER = 'svelte/compiler';

/** Major versions whose warning codes we map. */
export const SUPPORTED_SVELTE_MAJORS = [4, 5];

/** The installed Svelte compiler, checked for a version whose warnings we map. */
export async function loadSvelteCompiler(
  load: () => Promise<unknown> = () => import(/* @vite-ignore */ SVELTE_COMPILER),
): Promise<LoadedSvelte> {
  let mod: Partial<SvelteCompiler> | undefined;
  try {
    mod = (await load()) as Partial<SvelteCompiler>;
  } catch {
    return {
      ok: false,
      reason:
        'the Svelte compiler is not installed. svelte is an optional peer dependency of @clear-a11y/repo: install svelte 4 or 5 next to Clear A11Y (for example npm install --save-dev svelte) to lint .svelte files',
    };
  }
  const major = Number.parseInt(String(mod?.VERSION ?? ''), 10);
  if (typeof mod?.compile !== 'function' || typeof mod.parse !== 'function')
    return { ok: false, reason: 'svelte/compiler has no compile or parse function' };
  if (!SUPPORTED_SVELTE_MAJORS.includes(major))
    return {
      ok: false,
      reason: `the installed Svelte compiler is version ${String(mod.VERSION)}, and only Svelte 4 and 5 warnings are mapped`,
    };
  return { ok: true, compiler: mod as SvelteCompiler };
}

const snippetOf = (text: string) => {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > 200 ? `${s.slice(0, 199)}…` : s;
};

const pascal = (s: string) =>
  s
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');

/** Character offset of a 1-based line and 0-based column in `text`, or undefined. */
export function offsetOf(text: string, line: number, column: number): number | undefined {
  if (!Number.isInteger(line) || line < 1 || !Number.isInteger(column) || column < 0)
    return undefined;
  let offset = 0;
  for (let l = 1; l < line; l++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return undefined;
    offset = next + 1;
  }
  return Math.min(offset + column, text.length);
}

/** How each file's scripts are tried, in order (see `compileWarnings`). */
const SCRIPT_MODES: readonly ScriptMode[] = ['as-is', 'strip-types', 'blank'];

function compileWarnings(
  compiler: SvelteCompiler,
  code: string,
  file: string,
): { text: string; warnings: SvelteWarning[] } | { error: string } {
  let firstError: string | undefined;
  // The scripts as written first (Svelte 5 reads TypeScript), then with TypeScript types blanked
  // out (Svelte 4 reads only JavaScript), then blanked, so a script the compiler can't read
  // (TypeScript enums, a preprocessor language) still lets the markup be checked.
  for (const mode of SCRIPT_MODES) {
    const text = prepareSvelteSource(code, mode, stripTypes);
    if (text === undefined) continue;
    try {
      const result = compiler.compile(text, { filename: file, generate: false });
      return { text, warnings: Array.isArray(result?.warnings) ? result.warnings : [] };
    } catch (e) {
      const err = e as { message?: unknown; start?: { line?: unknown } };
      const where = typeof err.start?.line === 'number' ? ` (line ${err.start.line})` : '';
      // The first error is the one about the file as written.
      firstError ??= `${String(err.message ?? e).split('\n')[0]}${where}`;
    }
  }
  return { error: firstError ?? 'the Svelte compiler could not read the file' };
}

/** Lints one `.svelte` file's text. Positions point at the file as written. */
export function lintSvelteSource(
  compiler: SvelteCompiler,
  code: string,
  file: string,
): LintFileResult {
  const compiled = compileWarnings(compiler, code, file);
  if ('error' in compiled) return { messages: [], error: compiled.error };
  let ast: AstNode | undefined;
  let parsed = false;
  const component = pascal(basename(file, '.svelte'));
  const messages: LintMessage[] = [];
  for (const w of compiled.warnings) {
    const normalized = normalizeSvelteCode(String(w?.code ?? ''), String(w?.message ?? ''));
    if (!normalized || !w.start) continue;
    const message = cleanSvelteMessage(String(w.message ?? ''));
    const msg: LintMessage = {
      file,
      lintRuleId: svelteRuleId(normalized),
      line: w.start.line,
      column: w.start.column + 1,
      message,
      component,
    };
    const index =
      typeof w.start.character === 'number'
        ? w.start.character
        : offsetOf(compiled.text, w.start.line, w.start.column);
    if (index !== undefined) {
      if (!parsed) {
        parsed = true;
        try {
          ast = (compiler.parse(compiled.text) as { html?: AstNode })?.html;
        } catch {
          ast = undefined;
        }
      }
      const el = svelteElementAt(ast, index);
      if (el) {
        msg.element = fromSvelteElement(el);
        msg.snippet = snippetOf(code.slice(Number(el.start), startTagEnd(el, code)));
      }
    }
    messages.push(msg);
  }
  return { messages };
}
