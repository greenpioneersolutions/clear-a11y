import { constants as fsConstants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { RepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import { globToRegExp, listSourceFiles, DEFAULT_EXCLUDES } from '../../detect/files.js';
import { COMPUTED, type AttributeValue, type ElementInfo } from '../element.js';
import type { LintMessage } from '../lint.js';
import { judgeHtmlLang, problemMessage, type HtmlLangProblem } from './html-lang.js';

/**
 * The page-language check on plain HTML templates (3.1.1, #209 item 4): `index.html` of a Vite,
 * Vue or Angular app, `public/index.html` of Create React App and Vue CLI, and any other `.html`
 * file in the source folders that is a whole document. Read as text, never run; the `<html>`
 * start tag is found and parsed by hand (no regular expressions over the file).
 */

/** Lint rule ids, shared with the JSX rules (`plugin.ts`). */
export const PAGE_LANGUAGE_RULES = {
  missing: 'page-language/html-lang-missing',
  empty: 'page-language/html-lang-empty',
  invalid: 'page-language/html-lang-invalid',
} as const satisfies Record<HtmlLangProblem['kind'], string>;

/** Longest `<html>` start tag read; anything longer is generated or broken. */
const MAX_TAG = 8_000;

/** Openers of template code that can appear inside a start tag, with their closers. */
const TEMPLATE_CODE: ReadonlyArray<[string, string]> = [
  ['{{', '}}'],
  ['{%', '%}'],
  ['<%', '%>'],
  ['<?', '?>'],
  ['${', '}'],
  ['{', '}'],
];

/** The document shell found in an HTML file. */
export interface HtmlDocumentShell {
  /** Offset of `<html` (or of the doctype, when the file has no `<html>` tag). */
  offset: number;
  /** False when the file has a doctype but no `<html>` start tag (the element is implied). */
  hasTag: boolean;
  /** The start tag as written, whitespace collapsed (for evidence). */
  snippet: string;
  /** Attributes by name as written; template code in a value makes it `COMPUTED`. */
  attributes: Record<string, AttributeValue>;
  /** Template code between attributes (`<html {{ attrs }}>`): attributes we can't see. */
  dynamic: boolean;
}

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

/** Index of the end of a comment or template block starting at `i`, or -1 when it isn't one. */
function skipBlock(code: string, i: number): number {
  if (code.startsWith('<!--', i)) {
    const end = code.indexOf('-->', i + 4);
    return end < 0 ? code.length : end + 3;
  }
  return -1;
}

/** True when a value holds template code (`{{ lang }}`, `<%= lang %>`, `%LANG%`, `@lang`). */
function templated(value: string): boolean {
  for (const ch of value) if ('{}<>%$@[]()'.includes(ch)) return true;
  return false;
}

/**
 * Pure: the `<html>` start tag of an HTML file and its attributes, or a doctype with no `<html>`
 * tag, or null for a fragment (an Angular component template, a partial). Comments are skipped.
 */
export function findDocumentShell(code: string): HtmlDocumentShell | null {
  let doctype = -1;
  let i = code.indexOf('<');
  while (i >= 0 && i < code.length) {
    const skipped = skipBlock(code, i);
    if (skipped >= 0) {
      i = code.indexOf('<', skipped);
      continue;
    }
    if (doctype < 0 && code.slice(i, i + 9).toLowerCase() === '<!doctype') doctype = i;
    const after = code.charAt(i + 5);
    if (
      code.slice(i + 1, i + 5).toLowerCase() === 'html' &&
      (isSpace(after) || after === '>' || after === '/' || after === '')
    )
      return parseStartTag(code, i);
    i = code.indexOf('<', i + 1);
  }
  if (doctype < 0) return null;
  return {
    offset: doctype,
    hasTag: false,
    snippet: code.slice(doctype, code.indexOf('>', doctype) + 1 || doctype + 15).trim(),
    attributes: {},
    dynamic: false,
  };
}

/** Parses the attributes of the start tag at `start` (`<html ...>`), by hand. */
function parseStartTag(code: string, start: number): HtmlDocumentShell {
  const limit = Math.min(code.length, start + MAX_TAG);
  const attributes: Record<string, AttributeValue> = {};
  let dynamic = false;
  let p = start + 5;
  let end = limit;
  while (p < limit) {
    const c = code.charAt(p);
    if (isSpace(c) || c === '/') {
      p++;
      continue;
    }
    if (c === '>') {
      end = p + 1;
      break;
    }
    const block = TEMPLATE_CODE.find(([open]) => code.startsWith(open, p));
    if (block) {
      dynamic = true;
      const close = code.indexOf(block[1], p + block[0].length);
      p = close < 0 ? limit : close + block[1].length;
      continue;
    }
    let q = p;
    while (q < limit && !isSpace(code.charAt(q)) && !'=>'.includes(code.charAt(q))) q++;
    const name = code.slice(p, q);
    p = q;
    while (p < limit && isSpace(code.charAt(p))) p++;
    if (code.charAt(p) !== '=') {
      attributes[name] = true;
      continue;
    }
    p++;
    while (p < limit && isSpace(code.charAt(p))) p++;
    const quote = code.charAt(p);
    let value: string;
    if (quote === '"' || quote === "'") {
      const close = code.indexOf(quote, p + 1);
      const stop = close < 0 || close > limit ? limit : close;
      value = code.slice(p + 1, stop);
      p = stop + 1;
    } else {
      let r = p;
      while (r < limit && !isSpace(code.charAt(r)) && code.charAt(r) !== '>') r++;
      value = code.slice(p, r);
      p = r;
    }
    attributes[name] = templated(value) ? COMPUTED : value;
  }
  // A tag that never closed within the limit: we can't see all of it.
  if (end === limit && code.charAt(limit - 1) !== '>') dynamic = true;
  return {
    offset: start,
    hasTag: true,
    snippet: collapse(code.slice(start, Math.min(end, start + 200))),
    attributes,
    dynamic,
  };
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Attribute names that bind `lang` in a template language: Angular (`[lang]`, `[attr.lang]`,
 * `bind-lang`), Vue (`:lang`, `v-bind:lang`), Thymeleaf (`th:lang`) and the like.
 */
function bindsLang(name: string): boolean {
  const n = name.toLowerCase();
  if (n === 'lang') return false;
  let bare = n;
  for (const ch of '[]():@*') bare = bare.split(ch).join('');
  for (const prefix of ['v-bind', 'attr.', 'bind-', 'th', 'data-th-'])
    if (bare.startsWith(prefix)) bare = bare.slice(prefix.length);
  return bare === 'lang';
}

/** The `lang` input for `judgeHtmlLang` from a parsed document shell. */
export function langInputOf(shell: HtmlDocumentShell): Parameters<typeof judgeHtmlLang>[0] {
  const names = Object.keys(shell.attributes);
  const own = names.find((n) => n.toLowerCase() === 'lang');
  const bound = names.some(bindsLang);
  const value = own === undefined ? undefined : shell.attributes[own];
  return {
    lang:
      value === undefined
        ? bound
          ? null
          : undefined
        : value === COMPUTED
          ? null
          : value === true
            ? ''
            : value,
    dynamic: shell.dynamic || bound,
  };
}

/** 1-based line and column of `offset` in `code`. */
export function positionAt(code: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset; i++)
    if (code.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  return { line, column: offset - lineStart + 1 };
}

/**
 * Pure: the page-language lint message for one HTML file, or null when the file is a fragment or
 * its `lang` is fine. `file` is repo-relative.
 */
export function checkHtmlTemplate(code: string, file: string): LintMessage | null {
  const shell = findDocumentShell(code);
  if (!shell) return null;
  const problem = judgeHtmlLang(langInputOf(shell));
  if (!problem) return null;
  const element: ElementInfo = {
    tag: 'html',
    attributes: shell.attributes,
    hasSpread: shell.dynamic,
    isDomElement: true,
    syntax: 'html',
  };
  const message = shell.hasTag
    ? problemMessage(problem, 'html')
    : "The page has no <html> start tag, so it has no lang attribute and the page's language is not set.";
  return {
    file,
    lintRuleId: PAGE_LANGUAGE_RULES[problem.kind],
    ...positionAt(code, shell.offset),
    message,
    element,
    snippet: shell.snippet,
  };
}

/**
 * Repo-relative entry documents that live outside the usual source folders, or that every page of
 * an app is served in: SvelteKit's `src/app.html` is the shell of every page.
 */
export const ENTRY_DOCUMENTS = [
  'index.html',
  'public/index.html',
  'src/index.html',
  'src/app.html',
];

/**
 * Pure: an Astro component with its frontmatter (the `---` fenced script at the top) blanked out,
 * newlines kept, so `findDocumentShell` reads only the template and offsets still match the file.
 * Found with `indexOf`, no regular expressions.
 */
export function astroTemplate(code: string): string {
  let start = 0;
  while (start < code.length && isSpace(code.charAt(start))) start++;
  if (!code.startsWith('---', start)) return code;
  const close = code.indexOf('\n---', start + 3);
  const end = close < 0 ? code.length : close + 4;
  let out = code.slice(0, start);
  for (let i = start; i < end; i++) out += code.charAt(i) === '\n' ? '\n' : ' ';
  return out + code.slice(end);
}

/**
 * Pure: the page-language lint message for an Astro component, or null when it has no `<html>`
 * start tag (a component, not a layout) or its `lang` is fine.
 */
export function checkAstroTemplate(code: string, file: string): LintMessage | null {
  const template = astroTemplate(code);
  const shell = findDocumentShell(template);
  if (!shell?.hasTag) return null;
  return checkHtmlTemplate(template, file);
}

const join2 = (dir: string, name: string) => (dir === '.' ? name : `${dir}/${name}`);

/**
 * Reads a small text file in the repo, or undefined (missing, a link, a folder, too large). Opens
 * once without following links (they could point outside the repo), then checks and reads through
 * the same handle, so the file can't change between the check and the read.
 */
export async function readSmall(
  root: string,
  rel: string,
  maxBytes: number,
): Promise<string | undefined> {
  if (rel.split('/').includes('..')) return undefined;
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const handle = await open(join(root, rel), flags).catch(() => undefined);
  if (!handle) return undefined;
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) return undefined;
    return await handle.readFile('utf-8');
  } catch {
    return undefined;
  } finally {
    await handle.close();
  }
}

/**
 * Package folders whose `angular.json` turns on `localize`: `ng build --localize` writes each
 * locale's `lang` into its `index.html`, so the template's own `lang` isn't what ships.
 */
async function localizedAngularPackages(
  root: string,
  detection: RepoDetection,
  maxBytes: number,
): Promise<string[]> {
  if (!detection.frameworks.includes('angular')) return [];
  const out: string[] = [];
  for (const dir of detection.packages) {
    const text = await readSmall(root, join2(dir, 'angular.json'), maxBytes);
    if (text?.includes('"localize"')) out.push(dir);
  }
  return out;
}

const NEXT_CONFIGS = [
  'next.config.js',
  'next.config.mjs',
  'next.config.cjs',
  'next.config.ts',
  'next.config.mts',
];

/**
 * True when some package's `next.config.*` mentions `i18n`: Next.js's `<Html>` then sets `lang`
 * from the active locale (Pages Router). Read as text, never run; a mention in a comment counts,
 * which only keeps the check quiet.
 */
export async function nextSetsLang(
  root: string,
  detection: RepoDetection,
  maxBytes: number,
): Promise<boolean> {
  if (!detection.frameworks.includes('next')) return false;
  for (const dir of detection.packages)
    for (const name of NEXT_CONFIGS) {
      const text = await readSmall(root, join2(dir, name), maxBytes);
      if (text?.includes('i18n')) return true;
    }
  return false;
}

const inPackage = (file: string, dir: string) => dir === '.' || file.startsWith(`${dir}/`);

export interface HtmlTemplateResult {
  messages: LintMessage[];
  /** Files that are whole documents (have an `<html>` tag or a doctype), repo-relative. */
  documents: string[];
}

/**
 * Checks the repo's HTML documents for the page language. Lists `.html` and `.htm` files in the
 * source folders (with the lint layer's excludes and limits) and, unless `repo.include` narrows
 * the scan, each package's `index.html`, `public/index.html`, `src/index.html` and SvelteKit's
 * `src/app.html`, plus Astro layouts (`.astro` files whose template has an `<html>` tag). Reads
 * files; never runs repo code.
 */
export async function checkHtmlTemplates(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<HtmlTemplateResult> {
  const files = await listHtmlFiles(root, detection, config);
  const localized = await localizedAngularPackages(root, detection, config.maxFileBytes);
  const messages: LintMessage[] = [];
  const documents: string[] = [];
  for (const file of files) {
    const code = await readSmall(root, file, config.maxFileBytes);
    if (code === undefined || !findDocumentShell(code)) continue;
    documents.push(file);
    if (localized.some((dir) => inPackage(file, dir))) continue;
    const message = checkHtmlTemplate(code, file);
    if (message) messages.push(message);
  }
  // Astro layouts: an `.astro` file whose template has the `<html>` start tag.
  const astro = await listSourceFiles(root, config.include ?? detection.sourceDirs, {
    extensions: ['astro'],
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    maxFileBytes: config.maxFileBytes,
  });
  for (const file of astro.files) {
    const code = await readSmall(root, file, config.maxFileBytes);
    if (code === undefined) continue;
    const shell = findDocumentShell(astroTemplate(code));
    if (!shell?.hasTag) continue;
    documents.push(file);
    const message = checkAstroTemplate(code, file);
    if (message) messages.push(message);
  }
  return { messages, documents };
}

/**
 * The HTML files that may be whole documents, repo-relative and sorted: `.html` and `.htm` files in
 * the source folders (with the lint layer's excludes and limits) and, unless `repo.include` narrows
 * the scan, each package's `index.html`, `public/index.html` and `src/index.html` (which may not
 * exist). Lists files; reads none. Shared with the template-title check (`page-title/`).
 */
export async function listHtmlFiles(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<string[]> {
  const dirs = config.include ?? detection.sourceDirs;
  const listed = await listSourceFiles(root, dirs, {
    extensions: ['html', 'htm'],
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    maxFileBytes: config.maxFileBytes,
  });
  const files = new Set(listed.files);
  if (!config.include) {
    const excludes = [...DEFAULT_EXCLUDES, ...config.exclude].map(globToRegExp);
    for (const dir of detection.packages)
      for (const name of ENTRY_DOCUMENTS) {
        const rel = join2(dir, name);
        if (!files.has(rel) && !excludes.some((re) => re.test(rel))) files.add(rel);
      }
  }
  return [...files].sort();
}
