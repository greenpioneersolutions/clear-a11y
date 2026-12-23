import { open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Finding } from '@clear-a11y/core';
import { isLocalUrl } from '../runtime/storybook.js';
import { normalizeRepoPath, toPosix } from './paths.js';

/**
 * CSS rule -> repo stylesheet (#192 item 3, #188 item 4, #194 item 5). Runtime findings about a
 * focus style or a color carry the style sheet URL and line of the CSS rule responsible:
 * engine-keyboard's `evidence.data.focusStyleRules[].source` and engine-visual's
 * `evidence.data.colorRule.sheet` and `evidence.data.cause[].sheet`. In a repo scan that runs the
 * app, this maps that URL and line to a file and line in the repo, in two ways:
 *
 * 1. `served-file`: the dev server serves the repo file as it is (`/src/app.css` is
 *    `src/app.css`, `/theme.css` is `public/theme.css`), proven by the rule's line and the lines
 *    next to it reading the same in both.
 * 2. `source-map`: the served style sheet names a source map (`sourceMappingURL`, read from the
 *    same local server or from a `data:` URL), and the map points that line at one original file.
 *
 * Everything read here is untrusted: the style sheets, the maps and the paths in them. Only URLs
 * on this machine and on the page's own origin are fetched, redirects are not followed, sizes are
 * bounded, nothing is parsed with a backtracking regex, and every path must stay inside the repo
 * (`normalizeRepoPath`) and name a file that exists. Files under `node_modules` are left out:
 * they are not where the fix goes. Never guesses: a line the map spreads over several files or
 * far-apart lines (minified CSS) gives no location.
 */

/** The style sheet URL and 1-based line of the CSS rule responsible for a finding. */
export interface CssRuleRef {
  url: string;
  line: number;
}

/** How a CSS rule's location was found in the repo. */
export type CssSourceVia = 'served-file' | 'source-map';

/** The repo file and 1-based line of the CSS rule responsible for a finding. */
export interface CssSource {
  file: string;
  line: number;
  via: CssSourceVia;
}

/** Confidence of each way, for `evidence.data.sourceMatch` when it becomes the finding's source. */
export const CSS_SOURCE_CONFIDENCE: Readonly<Record<CssSourceVia, number>> = {
  // The rule's line and its neighbours read the same in the served file and the repo file.
  'served-file': 0.95,
  // The build's own map says so, but maps can be stale or approximate.
  'source-map': 0.9,
};

/** Longest URL read from evidence or a source map. */
export const MAX_URL_LENGTH = 2048;
/** Highest line number accepted from evidence or a map. */
export const MAX_LINE = 1_000_000;
/** Most characters of a served style sheet (or page) read. */
export const MAX_SHEET_CHARS = 5_000_000;
/** Most characters of a source map read (fetched, or decoded from a `data:` URL). */
export const MAX_MAP_CHARS = 10_000_000;
/** Most characters of a repo file read to check a line. */
export const MAX_REPO_FILE_BYTES = 5_000_000;
/** Most original lines one generated line may span before it counts as minified. */
export const MAX_LINE_SPAN = 10;
/** Most URLs fetched by one resolver (style sheets and maps together). */
export const MAX_FETCHES = 40;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A `{ url, line }` record from evidence, if it is a usable http(s) URL and line. */
function refFrom(v: unknown): CssRuleRef | undefined {
  if (!isRecord(v)) return undefined;
  const { url, line } = v;
  if (typeof url !== 'string' || typeof line !== 'number') return undefined;
  if (!Number.isInteger(line) || line < 1 || line > MAX_LINE) return undefined;
  if (url.length > MAX_URL_LENGTH) return undefined;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return undefined;
  return { url, line };
}

/**
 * The CSS rule responsible for a finding, from its evidence, or undefined. Pure.
 * - engine-keyboard `focusStyleRules` (winning rule first): the first rule that removes the
 *   outline or styles the focus state, the one the finding's message names.
 * - engine-visual `colorRule.sheet`: the rule that sets the text color.
 * - engine-visual `cause[].sheet`: the first declaration of the layout cause that has one.
 */
export function cssRuleRefOf(finding: Pick<Finding, 'evidence'>): CssRuleRef | undefined {
  const data = finding.evidence.data ?? {};
  const rules = data['focusStyleRules'];
  if (Array.isArray(rules)) {
    const rule = rules.find(
      (r) => isRecord(r) && (r['removesOutline'] === true || r['focusRule'] === true),
    ) as Record<string, unknown> | undefined;
    const ref = rule ? refFrom(rule['source']) : undefined;
    if (ref) return ref;
  }
  const color = data['colorRule'];
  if (isRecord(color)) {
    const ref = refFrom(color['sheet']);
    if (ref) return ref;
  }
  const cause = data['cause'];
  if (Array.isArray(cause)) {
    for (const d of cause.slice(0, 10)) {
      const ref = isRecord(d) ? refFrom(d['sheet']) : undefined;
      if (ref) return ref;
    }
  }
  return undefined;
}

/** The text of 1-based line `line` (without its line break), or undefined past the end. Pure. */
export function lineAt(text: string, line: number): string | undefined {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf('\n', start);
    if (next < 0) return undefined;
    start = next + 1;
  }
  if (start > text.length) return undefined;
  const end = text.indexOf('\n', start);
  const raw = text.slice(start, end < 0 ? text.length : end);
  return raw.endsWith('\r') ? raw.slice(0, -1) : raw;
}

/** True when a line has enough in it to identify it: three characters, one a letter or digit. */
function meaningful(line: string): boolean {
  if (line.length < 3) return false;
  for (const c of line) {
    const lower = c.toLowerCase();
    if ((lower >= 'a' && lower <= 'z') || (c >= '0' && c <= '9')) return true;
  }
  return false;
}

/**
 * True when line `line` of the served text and of the repo file read the same (ignoring the
 * indentation and trailing spaces), the line is not just a brace, and the lines just above and
 * below read the same too where both texts have them. Pure.
 */
export function linesAgree(served: string, repo: string, line: number): boolean {
  const a = lineAt(served, line)?.trim();
  const b = lineAt(repo, line)?.trim();
  if (a === undefined || b === undefined || a !== b || !meaningful(a)) return false;
  for (const n of [line - 1, line + 1]) {
    if (n < 1) continue;
    const x = lineAt(served, n);
    const y = lineAt(repo, n);
    if (x === undefined || y === undefined) continue;
    if (x.trim() !== y.trim()) return false;
  }
  return true;
}

const COMMENT_KEY = 'sourceMappingURL=';

/**
 * The URL in a style sheet's last `/*# sourceMappingURL=… *\/` comment (also the old `/*@`
 * form), or undefined. Found with `lastIndexOf`, never a regex. Pure.
 */
export function sourceMappingUrlOf(css: string): string | undefined {
  const at = css.lastIndexOf(COMMENT_KEY);
  if (at < 0) return undefined;
  // Only spaces between `/*#` and the key.
  let i = at - 1;
  while (i >= 0 && (css[i] === ' ' || css[i] === '\t')) i--;
  if (i < 2 || (css[i] !== '#' && css[i] !== '@') || css[i - 1] !== '*' || css[i - 2] !== '/')
    return undefined;
  const start = at + COMMENT_KEY.length;
  const close = css.indexOf('*/', start);
  if (close < 0) return undefined;
  let end = start;
  while (end < close) {
    const c = css[end] as string;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') break;
    end++;
  }
  const url = css.slice(start, end);
  return url ? url : undefined;
}

/** The text of a `data:` URL holding a source map (base64 or percent-encoded), or undefined. */
export function decodeDataUrl(url: string): string | undefined {
  if (!url.startsWith('data:')) return undefined;
  const comma = url.indexOf(',');
  if (comma < 0) return undefined;
  const header = url.slice(5, comma).toLowerCase();
  const body = url.slice(comma + 1);
  if (!header.startsWith('application/json')) return undefined;
  if (header.endsWith(';base64')) {
    if (body.length > Math.ceil((MAX_MAP_CHARS * 4) / 3) + 4) return undefined;
    return Buffer.from(body, 'base64').toString('utf-8');
  }
  if (body.length > MAX_MAP_CHARS * 3) return undefined;
  try {
    return decodeURIComponent(body);
  } catch {
    return undefined;
  }
}

/** The parts of a version 3 source map this reads. */
export interface SourceMapV3 {
  sources: (string | null)[];
  sourceRoot?: string;
  mappings: string;
}

/**
 * A version 3 source map from its JSON text, or undefined (index maps with `sections` are not
 * read). Drops the `)]}'` line some servers put in front of JSON. Pure.
 */
export function parseSourceMap(text: string): SourceMapV3 | undefined {
  if (text.length > MAX_MAP_CHARS) return undefined;
  let json = text;
  if (json.startsWith(")]}'")) {
    const nl = json.indexOf('\n');
    json = nl < 0 ? '' : json.slice(nl + 1);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isRecord(raw) || raw['version'] !== 3) return undefined;
  const { sources, mappings, sourceRoot } = raw;
  if (typeof mappings !== 'string' || !Array.isArray(sources)) return undefined;
  if (!sources.every((s) => typeof s === 'string' || s === null)) return undefined;
  return {
    sources: sources as (string | null)[],
    mappings,
    ...(typeof sourceRoot === 'string' && sourceRoot ? { sourceRoot } : {}),
  };
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_VALUE = new Map([...BASE64].map((c, i) => [c, i]));

/**
 * Decodes one segment's Base64 VLQ fields (`AAAA`, `SAAQ`), or undefined when it isn't valid
 * VLQ. Pure. Fields beyond 32 bits are refused rather than wrapped.
 */
export function decodeVlqSegment(segment: string): number[] | undefined {
  const out: number[] = [];
  let value = 0;
  let shift = 0;
  for (const c of segment) {
    const digit = BASE64_VALUE.get(c);
    if (digit === undefined || shift > 30) return undefined;
    value += (digit & 31) * 2 ** shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    const negative = value % 2 === 1;
    const n = Math.floor(value / 2);
    out.push(negative ? -n : n);
    value = 0;
    shift = 0;
  }
  return shift === 0 ? out : undefined;
}

/**
 * The original source and 1-based line that generated line `line` (1-based) comes from, or
 * undefined. Reads the mappings up to that line only. Takes the line's first mapped segment, and
 * gives nothing when the line has no mapped segment, or when its segments point into more than
 * one source or spread over more than `MAX_LINE_SPAN` original lines (minified CSS: without a
 * column the rule can't be told apart). Pure.
 */
export function originalLine(
  map: SourceMapV3,
  line: number,
): { source: string; line: number } | undefined {
  if (!Number.isInteger(line) || line < 1 || line > MAX_LINE) return undefined;
  const target = line - 1;
  const { mappings } = map;
  let genLine = 0;
  let src = 0;
  let origLine = 0;
  const found: { src: number; line: number }[] = [];
  let start = 0;
  for (let i = 0; i <= mappings.length; i++) {
    const c = i < mappings.length ? mappings[i] : ';';
    if (c !== ';' && c !== ',') continue;
    if (i > start) {
      const fields = decodeVlqSegment(mappings.slice(start, i));
      if (!fields || (fields.length !== 1 && fields.length !== 4 && fields.length !== 5))
        return undefined;
      if (fields.length >= 4) {
        src += fields[1] as number;
        origLine += fields[2] as number;
        if (genLine === target) found.push({ src, line: origLine });
      }
    }
    start = i + 1;
    if (c === ';') {
      genLine++;
      if (genLine > target) break;
    }
  }
  const first = found[0];
  if (!first) return undefined;
  let lo = first.line;
  let hi = first.line;
  for (const f of found) {
    if (f.src !== first.src) return undefined;
    lo = Math.min(lo, f.line);
    hi = Math.max(hi, f.line);
  }
  if (hi - lo > MAX_LINE_SPAN || first.line < 0) return undefined;
  const source = map.sources[first.src];
  if (typeof source !== 'string' || !source) return undefined;
  const root = map.sourceRoot;
  const joined =
    root && !hasScheme(source) && !source.startsWith('/')
      ? `${root.endsWith('/') ? root : `${root}/`}${source}`
      : source;
  return { source: joined, line: first.line + 1 };
}

/** True when the text starts with a URL scheme (`http:`, `webpack:`, `file:`). */
function hasScheme(value: string): boolean {
  const colon = value.indexOf(':');
  if (colon < 2) return false; // `C:` is a drive letter, not a scheme.
  for (let i = 0; i < colon; i++) {
    const c = value[i] as string;
    const ok =
      (c >= 'a' && c <= 'z') ||
      (c >= 'A' && c <= 'Z') ||
      (i > 0 && ((c >= '0' && c <= '9') || c === '+' || c === '-' || c === '.'));
    if (!ok) return false;
  }
  return true;
}

/** Repo-relative path of an absolute file path inside the repo, else undefined. */
function insideRoot(absolute: string, repoRoot: string): string | undefined {
  const root = toPosix(repoRoot);
  const file = toPosix(absolute);
  const prefix = root.endsWith('/') ? root : `${root}/`;
  if (!file.startsWith(prefix)) return undefined;
  return normalizeRepoPath(file, repoRoot);
}

/** A repo path we may point at: inside the repo, and not a dependency's file. */
function usable(rel: string | undefined): string | undefined {
  if (!rel || rel.includes('\0')) return undefined;
  return rel.split('/').includes('node_modules') ? undefined : rel;
}

/** `/a%20b.css` -> `/a b.css`, or undefined when the escape is broken. */
function decodePath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
}

/** Cuts a `?query` or `#hash` off a path from a source map. */
function withoutQuery(value: string): string {
  const q = value.indexOf('?');
  const h = value.indexOf('#');
  const cut = Math.min(q < 0 ? value.length : q, h < 0 ? value.length : h);
  return value.slice(0, cut);
}

/**
 * The repo-relative path a source map's source names, or undefined when it points outside the
 * repo, at another origin or into `node_modules`. Reads `webpack://<name>/./src/app.css`,
 * `file:///…` and absolute paths inside the repo, Vite's `/@fs/…`, server paths (`/src/app.css`)
 * and paths relative to the map's URL. The caller checks that the file exists. Pure.
 */
export function repoPathFromMapSource(
  source: string,
  mapUrl: string,
  repoRoot: string,
): string | undefined {
  if (!source || source.length > MAX_URL_LENGTH) return undefined;
  const s = withoutQuery(source.trim());
  if (s.startsWith('webpack://')) {
    // `webpack:///src/a.css`, or `webpack://<name>/./src/a.css` with the bundle's name first.
    const rest = s.slice('webpack://'.length);
    const slash = rest.indexOf('/');
    if (slash < 0) return undefined;
    return usable(normalizeRepoPath(slash === 0 ? rest : rest.slice(slash + 1), repoRoot));
  }
  if (s.startsWith('file://')) {
    let path: string;
    try {
      path = fileURLToPath(s);
    } catch {
      return undefined;
    }
    return usable(insideRoot(path, repoRoot));
  }
  if (/^[a-zA-Z]:[\\/]/.test(s)) return usable(insideRoot(s, repoRoot));
  let base: URL;
  let url: URL;
  try {
    base = new URL(mapUrl);
    url = new URL(s, base);
  } catch {
    return undefined;
  }
  if (url.origin !== base.origin) return undefined;
  const path = decodePath(url.pathname);
  if (path === undefined) return undefined;
  if (path.startsWith('/@fs/')) return usable(insideRoot(path.slice('/@fs'.length), repoRoot));
  // An absolute path inside the repo, else a path on the dev server (`/src/app.css`).
  return usable(insideRoot(path, repoRoot) ?? normalizeRepoPath(path, repoRoot));
}

/**
 * Repo files a dev server may be serving as they are at `url`: the path itself, `index.html` for
 * a folder, and the same path under `public/` (Vite, Create React App). Pure.
 */
export function servedPathCandidates(url: string, repoRoot: string): string[] {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return [];
  }
  const path = decodePath(u.pathname);
  if (path === undefined) return [];
  const rel = path.endsWith('/') ? `${path}index.html` : path;
  const out: string[] = [];
  for (const candidate of [rel, `/public${rel.startsWith('/') ? '' : '/'}${rel}`]) {
    const r = usable(normalizeRepoPath(candidate, repoRoot));
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}

/** The parts of a `fetch` response read here. */
export interface TextResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
}

/** A `fetch`-like function (the global `fetch` by default; tests pass their own). */
export type TextFetch = (
  url: string,
  init?: { signal?: AbortSignal; redirect?: 'manual' },
) => Promise<TextResponse>;

export interface CssSourceOptions {
  /** Default: the global `fetch`. */
  fetch?: TextFetch;
  /** Per request. Default 5000 ms. */
  timeoutMs?: number;
}

/** Same origin, on this machine, http(s). */
function sameLocalOrigin(url: string, pageUrl: string): boolean {
  if (!isLocalUrl(url) || !isLocalUrl(pageUrl)) return false;
  try {
    return new URL(url).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

const withoutHash = (url: string) => {
  const h = url.indexOf('#');
  return h < 0 ? url : url.slice(0, h);
};

/**
 * Maps CSS rule references to repo files for one scan, caching what it fetches and reads. The
 * returned function never throws: anything it can't prove gives undefined.
 */
export function createCssSourceResolver(
  repoRoot: string,
  options: CssSourceOptions = {},
): (ref: CssRuleRef, pageUrl: string) => Promise<CssSource | undefined> {
  const doFetch = options.fetch ?? (globalThis.fetch as unknown as TextFetch | undefined);
  const timeoutMs = options.timeoutMs ?? 5_000;
  const fetched = new Map<string, Promise<string | undefined>>();
  const files = new Map<string, Promise<string | undefined>>();

  const fetchText = (url: string, max: number): Promise<string | undefined> => {
    const key = withoutHash(url);
    const cached = fetched.get(key);
    if (cached) return cached;
    if (!doFetch || fetched.size >= MAX_FETCHES) return Promise.resolve(undefined);
    const p = (async () => {
      try {
        const res = await doFetch(key, {
          signal: AbortSignal.timeout(timeoutMs),
          // A redirect could lead off this machine: a 3xx is not followed.
          redirect: 'manual',
        });
        if (!res.ok) return undefined;
        const length = Number(res.headers?.get('content-length') ?? '0');
        if (length > max) return undefined;
        const text = await res.text();
        return text.length > max ? undefined : text;
      } catch {
        return undefined;
      }
    })();
    fetched.set(key, p);
    return p;
  };

  const repoText = (file: string): Promise<string | undefined> => {
    const cached = files.get(file);
    if (cached) return cached;
    const p = (async () => {
      const path = join(repoRoot, file);
      // One open handle for the size check and the read, so the file can't change in between.
      let handle: FileHandle | undefined;
      try {
        handle = await open(path, 'r');
        const s = await handle.stat();
        if (!s.isFile() || s.size > MAX_REPO_FILE_BYTES) return undefined;
        return await handle.readFile('utf-8');
      } catch {
        return undefined;
      } finally {
        await handle?.close().catch(() => undefined);
      }
    })();
    files.set(file, p);
    return p;
  };

  const viaMap = async (ref: CssRuleRef, served: string): Promise<CssSource | undefined> => {
    const mapRef = sourceMappingUrlOf(served);
    if (!mapRef) return undefined;
    let mapText: string | undefined;
    let mapUrl: string;
    if (mapRef.startsWith('data:')) {
      mapText = decodeDataUrl(mapRef);
      mapUrl = ref.url;
    } else {
      if (mapRef.length > MAX_URL_LENGTH) return undefined;
      try {
        mapUrl = new URL(mapRef, ref.url).href;
      } catch {
        return undefined;
      }
      if (!sameLocalOrigin(mapUrl, ref.url)) return undefined;
      mapText = await fetchText(mapUrl, MAX_MAP_CHARS);
    }
    const map = mapText === undefined ? undefined : parseSourceMap(mapText);
    const original = map ? originalLine(map, ref.line) : undefined;
    if (!original) return undefined;
    const file = repoPathFromMapSource(original.source, mapUrl, repoRoot);
    if (!file) return undefined;
    const text = await repoText(file);
    if (text === undefined || lineAt(text, original.line) === undefined) return undefined;
    return { file, line: original.line, via: 'source-map' };
  };

  return async (ref, pageUrl) => {
    try {
      if (!sameLocalOrigin(ref.url, pageUrl)) return undefined;
      const served = await fetchText(ref.url, MAX_SHEET_CHARS);
      if (served === undefined) return undefined;
      for (const file of servedPathCandidates(ref.url, repoRoot)) {
        const text = await repoText(file);
        if (text !== undefined && linesAgree(served, text, ref.line))
          return { file, line: ref.line, via: 'served-file' };
      }
      return await viaMap(ref, served);
    } catch {
      return undefined;
    }
  };
}
