import { MAX_SCHEMA_NODES } from './collect.js';
import { SCHEMA_ATTRIBUTES, type SchemaNode } from './types.js';

/** Longest snippet the parser reads (characters). Longer input is cut and checked as truncated. */
export const MAX_SNIPPET_LENGTH = 200_000;

export interface ParsedSnippet {
  nodes: SchemaNode[];
  /** The snippet was longer than MAX_SNIPPET_LENGTH or had more elements than allowed. */
  truncated: boolean;
}

const WANTED = new Set(SCHEMA_ATTRIBUTES);
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
/** Elements whose content is raw text, skipped up to their end tag (and never listed). */
const RAW = new Set(['script', 'style', 'textarea', 'title', 'template', 'noscript']);

const isSpace = (c: string | undefined) =>
  c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isNameStart = (c: string | undefined) =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
const isNameChar = (c: string | undefined) =>
  c !== undefined &&
  ((c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    c === '-' ||
    c === '_' ||
    c === ':' ||
    c === '.');

/** A JSX component (`<Tabs.Panel>`, `<MyListbox>`) or a custom element: we can't see what it renders. */
const isOpaqueTag = (tag: string) =>
  tag.includes('-') || tag.includes('.') || tag[0] !== tag[0]!.toLowerCase();

/** Index just past the string literal that starts at `k` (quote at `k`). */
function skipString(src: string, k: number): number {
  const q = src[k];
  for (let j = k + 1; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === q) return j + 1;
  }
  return src.length;
}

/** Index just past the balanced `{...}` JSX expression that starts at `k`. */
function skipBraces(src: string, k: number): number {
  let depth = 0;
  let j = k;
  while (j < src.length) {
    const c = src[j];
    if (c === '"' || c === "'" || c === '`') {
      j = skipString(src, j);
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j + 1;
    j++;
  }
  return src.length;
}

/** The value of a JSX expression that is a plain string literal (`{"tabpanel"}`), else undefined. */
function literal(expr: string): string | undefined {
  const s = expr.trim();
  const q = s[0];
  if (s.length < 2 || (q !== '"' && q !== "'" && q !== '`') || s[s.length - 1] !== q)
    return undefined;
  const inner = s.slice(1, -1);
  if (inner.includes(q) || inner.includes('\\') || (q === '`' && inner.includes('${')))
    return undefined;
  return inner;
}

interface Tag {
  attrs: Record<string, string>;
  selfClosing: boolean;
  end: number;
}

/** Reads the attributes of a start tag from `j` (just after the tag name) up to its `>`. */
function readAttributes(src: string, from: number): Tag {
  const attrs: Record<string, string> = {};
  const n = src.length;
  let j = from;
  while (j < n) {
    while (isSpace(src[j])) j++;
    const c = src[j];
    if (c === undefined) break;
    if (c === '>') return { attrs, selfClosing: false, end: j + 1 };
    if (c === '/' && src[j + 1] === '>') return { attrs, selfClosing: true, end: j + 2 };
    if (c === '{') {
      j = skipBraces(src, j); // JSX spread: {...props}
      continue;
    }
    const start = j;
    while (j < n && !isSpace(src[j]) && src[j] !== '=' && src[j] !== '>' && src[j] !== '/') j++;
    if (j === start) {
      j++; // a stray character ('/', '=' or a quote): skip it
      continue;
    }
    const name = src.slice(start, j).toLowerCase();
    while (isSpace(src[j])) j++;
    let value: string | undefined = '';
    if (src[j] === '=') {
      j++;
      while (isSpace(src[j])) j++;
      const q = src[j];
      if (q === '"' || q === "'") {
        const close = src.indexOf(q, j + 1);
        value = src.slice(j + 1, close < 0 ? n : close);
        j = close < 0 ? n : close + 1;
      } else if (q === '{') {
        const end = skipBraces(src, j);
        value = literal(src.slice(j + 1, end - 1));
        j = end;
      } else {
        const s = j;
        while (j < n && !isSpace(src[j]) && src[j] !== '>') j++;
        value = src.slice(s, j);
      }
    }
    if (value !== undefined && WANTED.has(name) && !(name in attrs)) attrs[name] = value;
  }
  return { attrs, selfClosing: false, end: n };
}

/** A short label for a snippet element: `tag#id`, else `tag[role=x]`, plus its line. */
function label(tag: string, attrs: Record<string, string>, line: number): string {
  const id = attrs['id'];
  const role = attrs['role'];
  const base = id ? `${tag}#${id}` : role ? `${tag}[role="${role}"]` : tag;
  return `${base} (line ${line})`;
}

/**
 * Parses an HTML or JSX component snippet into the element list the widget schema check reads.
 * Hand-written and linear (no regular expressions on the input): it understands start and end
 * tags, quoted and unquoted attribute values, JSX expressions (`{...}`, of which only plain string
 * literals count as values), spreads, fragments, comments and void elements. It is forgiving, like
 * a browser: stray end tags are ignored and open elements close with their parent.
 */
export function parseSnippet(source: string, max: number = MAX_SCHEMA_NODES): ParsedSnippet {
  let truncated = source.length > MAX_SNIPPET_LENGTH;
  const src = truncated ? source.slice(0, MAX_SNIPPET_LENGTH) : source;
  const n = src.length;
  const lowerSrc = src.toLowerCase();
  const nodes: SchemaNode[] = [];
  const stack: number[] = [];
  let line = 1;
  let counted = 0;
  const lineAt = (pos: number) => {
    for (; counted < pos && counted < n; counted++) if (src[counted] === '\n') line++;
    return line;
  };
  const top = () => (stack.length ? stack[stack.length - 1]! : -1);

  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c !== '<') {
      if (!isSpace(c) && top() >= 0) nodes[top()]!.text = true;
      i++;
      continue;
    }
    const next = src[i + 1];
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
    } else if (next === '!' || next === '?') {
      const end = src.indexOf('>', i);
      i = end < 0 ? n : end + 1;
    } else if (next === '>') {
      i += 2; // JSX fragment <>
    } else if (next === '/') {
      let j = i + 2;
      while (isNameChar(src[j])) j++;
      const name = src.slice(i + 2, j);
      const end = src.indexOf('>', j);
      i = end < 0 ? n : end + 1;
      if (!name) continue; // fragment </>
      const lower = name.toLowerCase();
      for (let k = stack.length - 1; k >= 0; k--) {
        const t = nodes[stack[k]!]!.tag;
        if (t === name || t === lower) {
          stack.length = k;
          break;
        }
      }
    } else if (isNameStart(next)) {
      let j = i + 1;
      while (isNameChar(src[j])) j++;
      const raw = src.slice(i + 1, j);
      const opaque = isOpaqueTag(raw);
      const tag = opaque ? raw : raw.toLowerCase();
      const at = lineAt(i);
      const { attrs, selfClosing, end } = readAttributes(src, j);
      i = end;
      if (!opaque && RAW.has(tag)) {
        if (!selfClosing) {
          const close = lowerSrc.indexOf(`</${tag}`, i);
          i = close < 0 ? n : close;
        }
        continue;
      }
      if (nodes.length >= max) {
        truncated = true;
        break;
      }
      nodes.push({
        tag,
        parent: top(),
        attrs,
        ...(opaque ? { opaque: true } : {}),
        selector: label(tag, attrs, at),
        line: at,
      });
      if (!selfClosing && !VOID.has(tag)) stack.push(nodes.length - 1);
    } else {
      if (top() >= 0) nodes[top()]!.text = true; // a literal "<" in text
      i++;
    }
  }
  return { nodes, truncated };
}
