import type { AstNode } from '../element.js';
import { importSpecifiers, parseSource } from './ast.js';
import { isHeadLikeComponent, isTitleProp, titleSignals } from './evidence.js';

/**
 * Reads a Svelte component (`+page.svelte`, `+layout.svelte`, `$lib/Seo.svelte`) for the
 * route-title check without a Svelte compiler: the `<script>` blocks are parsed with
 * typescript-eslint, and the markup is scanned by hand (no regular expressions over the file).
 */

export interface SvelteFile {
  /** Each `<script>` block, parsed; undefined for a block that doesn't parse. */
  scripts: Array<AstNode | undefined>;
  /**
   * The markup can set the title: a `<title>`, a component or `{@html}` inside `<svelte:head>`, or
   * a title prop on a head-like component (`<Seo title="Orders" />`, `<MetaTags {title} />`).
   */
  markupSetsTitle: boolean;
}

/** Longest start tag read; anything longer is generated or broken. */
const MAX_TAG = 4_000;

interface Block {
  /** Offset of `<tag`. */
  open: number;
  /** Content between the start tag and the end tag. */
  start: number;
  end: number;
  /** Offset just past the end tag (or the end of the file). */
  after: number;
}

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isNameChar = (c: string) =>
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  c === '_' ||
  c === '-' ||
  c === ':' ||
  c === '.' ||
  c === '$';

/** Every `<tag …>…</tag>` block, in order. `lower` is the file lowercased. */
function blocks(lower: string, tag: string): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lower.length) {
    const at = lower.indexOf(`<${tag}`, i);
    if (at < 0) break;
    const next = lower.charAt(at + tag.length + 1);
    if (!(isSpace(next) || next === '>' || next === '/')) {
      i = at + 1;
      continue;
    }
    const gt = lower.indexOf('>', at);
    if (gt < 0) break;
    if (lower.charAt(gt - 1) === '/') {
      i = gt + 1;
      continue;
    }
    const close = lower.indexOf(`</${tag}`, gt + 1);
    const end = close < 0 ? lower.length : close;
    const closeGt = close < 0 ? -1 : lower.indexOf('>', close);
    const after = closeGt < 0 ? lower.length : closeGt + 1;
    out.push({ open: at, start: gt + 1, end, after });
    i = after;
  }
  return out;
}

/** `code` with the given ranges blanked out (newlines kept, so offsets and lines stay put). */
function blank(code: string, ranges: ReadonlyArray<[number, number]>): string {
  const chars = code.split('');
  for (const [s, e] of ranges) for (let k = s; k < e; k++) if (chars[k] !== '\n') chars[k] = ' ';
  return chars.join('');
}

/** HTML comments in `code`, as [start, end) ranges. */
function comments(code: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let i = code.indexOf('<!--');
  while (i >= 0) {
    const end = code.indexOf('-->', i + 4);
    const stop = end < 0 ? code.length : end + 3;
    out.push([i, stop]);
    i = code.indexOf('<!--', stop);
  }
  return out;
}

/**
 * The attribute names of a component's start tag beginning at `from` (just past its name):
 * `title="x"`, `title={x}`, `{title}` and `bind:title` give "title"; a spread (`{...props}`) gives
 * "...". Quotes and braces are skipped; reading stops at the tag's `>` or after `MAX_TAG` chars.
 */
export function componentAttributes(code: string, from: number): string[] {
  const names: string[] = [];
  const limit = Math.min(code.length, from + MAX_TAG);
  let p = from;
  let expectValue = false;
  while (p < limit) {
    const c = code.charAt(p);
    if (c === '>') break;
    if (c === '"' || c === "'") {
      const close = code.indexOf(c, p + 1);
      p = close < 0 || close >= limit ? limit : close + 1;
      expectValue = false;
      continue;
    }
    if (c === '{') {
      // Skip to the matching brace, counting nested ones.
      let depth = 1;
      let q = p + 1;
      while (q < limit && depth > 0) {
        const d = code.charAt(q);
        if (d === '{') depth++;
        else if (d === '}') depth--;
        q++;
      }
      if (!expectValue) {
        const inner = code.slice(p + 1, q - 1).trim();
        if (inner.startsWith('...')) names.push('...');
        else if (inner) names.push(inner);
      }
      expectValue = false;
      p = q;
      continue;
    }
    if (c === '=') {
      expectValue = true;
      p++;
      continue;
    }
    if (isNameChar(c)) {
      let q = p;
      while (q < limit && isNameChar(code.charAt(q))) q++;
      if (!expectValue) {
        const raw = code.slice(p, q);
        const colon = raw.lastIndexOf(':');
        names.push(colon >= 0 ? raw.slice(colon + 1) : raw);
      }
      expectValue = false;
      p = q;
      continue;
    }
    p++;
  }
  return names;
}

/** True when the markup passes a title to a head-like component (`<Seo title=…>`, `<MetaTags {title}>`). */
function componentTitleProp(markup: string): boolean {
  let i = markup.indexOf('<');
  while (i >= 0 && i < markup.length) {
    const first = markup.charAt(i + 1);
    if (first >= 'A' && first <= 'Z') {
      let q = i + 1;
      while (q < markup.length && q - i < 200 && isNameChar(markup.charAt(q))) q++;
      const full = markup.slice(i + 1, q);
      const last = full.slice(full.lastIndexOf('.') + 1);
      if (isHeadLikeComponent(last)) {
        const attrs = componentAttributes(markup, q);
        if (attrs.some((a) => a === '...' || isTitleProp(a))) return true;
      }
      i = markup.indexOf('<', q);
      continue;
    }
    i = markup.indexOf('<', i + 1);
  }
  return false;
}

/** True when `<svelte:head>` content can set the title. */
function headSetsTitle(content: string): boolean {
  if (content.toLowerCase().includes('<title')) return true;
  if (content.includes('{@html')) return true;
  // A component in the head (svelte-meta-tags' <MetaTags>, an app's <Seo>) may render one.
  for (let i = content.indexOf('<'); i >= 0; i = content.indexOf('<', i + 1)) {
    const c = content.charAt(i + 1);
    if (c >= 'A' && c <= 'Z') return true;
  }
  return false;
}

/** Pure: a Svelte component's scripts and whether its markup sets the title. */
export function readSvelte(file: string, code: string): SvelteFile {
  const lower = code.toLowerCase();
  const scriptBlocks = blocks(lower, 'script');
  const styleBlocks = blocks(lower, 'style');
  const scripts = scriptBlocks.map((b) => parseSource(`${file}.ts`, code.slice(b.start, b.end)));
  const markup = blank(code, [
    ...scriptBlocks.map((b): [number, number] => [b.open, b.after]),
    ...styleBlocks.map((b): [number, number] => [b.open, b.after]),
    ...comments(code),
  ]);
  const heads = blocks(markup.toLowerCase(), 'svelte:head');
  const markupSetsTitle =
    heads.some((h) => headSetsTitle(markup.slice(h.start, h.end))) || componentTitleProp(markup);
  return { scripts, markupSetsTitle };
}

/** True when the component can set the title; a script that doesn't parse counts (we can't tell). */
export function svelteSetsTitle(file: SvelteFile): boolean {
  return file.markupSetsTitle || file.scripts.some((s) => !s || titleSignals(s).length > 0);
}

/** Import specifiers of a component's scripts. */
export function svelteImports(file: SvelteFile): string[] {
  return [...new Set(file.scripts.flatMap((s) => (s ? importSpecifiers(s) : [])))];
}
