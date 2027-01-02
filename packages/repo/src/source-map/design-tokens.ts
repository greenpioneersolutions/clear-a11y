import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseColor, type Finding, type Rgba } from '@clear-a11y/core';
import { listSourceFiles } from '../detect/files.js';
import { parseJsonWithLines } from './json-lines.js';

/**
 * Failing color -> design token (#188 item 4, #562). In a repo scan, a contrast finding whose
 * failing color comes from a design token names that token, so the developer fixes the token once
 * instead of one element: "the text color #777777 comes from `--color-text-muted` in
 * src/styles/tokens.css:12".
 *
 * Deterministic only. Token definitions are read from the repo: CSS custom properties
 * (`--color-text-muted: #777;`, also inside Tailwind v4's `@theme` and in the `<style>` blocks of
 * Vue, Svelte, Astro and HTML files), Sass variables (`$text-muted: #777;`) and token files in the
 * W3C Design Tokens format (`*.tokens.json`, `tokens.json`, `*.tokens`, or JSON under a `tokens`
 * or `design-tokens` folder). Aliases (`var(--gray-500)`, `$gray-500`, `{color.gray.500}`) are
 * followed. A token matches when its color and the failing color are the same RGB and alpha after
 * both are normalised to 8 bits per channel. When the CSS rule that sets the color references a
 * custom property directly (engine-visual's `evidence.data.colorRule.value` is `var(--name)`), that
 * token is named; otherwise every token with the same value is listed (capped), and the fix says
 * several share it. Nothing is guessed: no match, no token.
 *
 * Everything read here is untrusted repo content: files are bounded in size and number, and
 * nothing is parsed with a backtracking regex.
 */

/** What part of the element the failing color paints. */
export type ColorPart = 'text' | 'background' | 'border' | 'placeholder';

/** Where a token definition was written. */
export type TokenFormat = 'css' | 'scss' | 'json';

/** One token definition found in a repo file. */
export interface TokenDefinition {
  /** `--color-text-muted`, `$text-muted` or `color.text.muted` (the JSON path). */
  name: string;
  /** Repo-relative POSIX path. */
  file: string;
  /** 1-based line of the name. */
  line: number;
  /** The value as written (trimmed, without `!important` or `!default`). */
  value: string;
  format: TokenFormat;
}

/** A definition with the colors its value resolves to. */
export interface DesignToken extends TokenDefinition {
  /** Color keys (`#rrggbb`, or `#rrggbbaa` when not opaque) the value resolves to. */
  colors: string[];
  /** The aliases the value goes through to reach a color, first hop first (empty for a literal). */
  via: string[];
}

export interface DesignTokenIndex {
  byName: ReadonlyMap<string, readonly DesignToken[]>;
  byColor: ReadonlyMap<string, readonly DesignToken[]>;
  /** Number of definitions indexed. */
  size: number;
  /** True when a file or token cap left definitions out. */
  truncated: boolean;
}

/** A token named in a finding (`evidence.data.designTokens.tokens[]`). */
export interface DesignTokenRef {
  name: string;
  file: string;
  line: number;
  value: string;
  format: TokenFormat;
  /** The aliases its value goes through, when it is an alias. */
  via?: string[];
}

/** `evidence.data.designTokens`. */
export interface DesignTokenMatch {
  /**
   * The failing color, `#rrggbb` (or `#rrggbbaa`). Absent when the finding names only the
   * declaration (`border-color: var(--name)` in a field boundary finding), not the color.
   */
  color?: string;
  part: ColorPart;
  /**
   * `reference`: the CSS rule that sets the color uses this token (`var(--name)`). `value`: the
   * token has the same color; the element may or may not use it.
   */
  match: 'reference' | 'value';
  /** At most MAX_TOKENS_LISTED tokens. */
  tokens: DesignTokenRef[];
  /** How many tokens matched before the cap. */
  total: number;
}

/** Most tokens listed in one finding. */
export const MAX_TOKENS_LISTED = 5;
/** Longest token value parsed as a color. */
export const MAX_TOKEN_VALUE = 200;
/** Longest token name kept. */
export const MAX_TOKEN_NAME = 200;
/** Most characters of one file scanned for definitions. */
export const MAX_TOKEN_FILE_CHARS = 1_000_000;
/** Most definitions read from one file. */
export const MAX_TOKENS_PER_FILE = 5_000;
/** Most definitions indexed for a repo. */
export const MAX_TOKENS = 20_000;
/** Most aliases followed from one token. */
export const MAX_ALIAS_DEPTH = 8;

// ---------------------------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex2 = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');

/** `#rrggbb`, or `#rrggbbaa` when not opaque: channels and alpha rounded to 8 bits. Pure. */
export function colorKey(c: Rgba): string {
  const a = Math.round(clamp(c.a, 0, 1) * 255);
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${a === 255 ? '' : hex2(a)}`;
}

const HEX = new Set('0123456789abcdef');

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` (lower case). */
function parseHexColor(v: string): Rgba | undefined {
  const h = v.slice(1);
  if (![3, 4, 6, 8].includes(h.length) || ![...h].every((c) => HEX.has(c))) return undefined;
  const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
  const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
  return { r: at(0), g: at(2), b: at(4), a: full.length === 8 ? at(6) / 255 : 1 };
}

const NUMBER_CHARS = new Set('0123456789.+-e');

/** A plain CSS number (`12`, `-1.5`, `1e2`), or NaN. */
function cssNumber(s: string): number {
  if (!s || ![...s].every((c) => NUMBER_CHARS.has(c))) return NaN;
  return Number(s);
}

/** A number or percentage: a percentage is `percentOf` at 100%. NaN when it is neither. */
function numberOrPercent(s: string, percentOf: number): number {
  return s.endsWith('%') ? (cssNumber(s.slice(0, -1)) / 100) * percentOf : cssNumber(s);
}

/** The arguments of `rgb()`/`hsl()`, split on commas, spaces and the alpha slash. */
function colorArgs(inner: string): string[] | undefined {
  const out: string[] = [];
  let cur = '';
  for (const c of inner) {
    if (c === ',' || c === '/' || c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      if (cur) out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out.length === 3 || out.length === 4 ? out : undefined;
}

const alphaOf = (s: string | undefined) => (s === undefined ? 1 : numberOrPercent(s, 1));

function rgbFrom(inner: string): Rgba | undefined {
  const args = colorArgs(inner);
  if (!args) return undefined;
  const [r, g, b] = args.slice(0, 3).map((s) => numberOrPercent(s, 255)) as [
    number,
    number,
    number,
  ];
  const a = alphaOf(args[3]);
  return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a: clamp(a, 0, 1) } : undefined;
}

const HUE_UNITS: readonly [string, number][] = [
  ['grad', 0.9],
  ['turn', 360],
  ['rad', 180 / Math.PI],
  ['deg', 1],
];

function hueOf(s: string): number {
  for (const [unit, factor] of HUE_UNITS)
    if (s.endsWith(unit)) return cssNumber(s.slice(0, -unit.length)) * factor;
  return cssNumber(s);
}

function hslFrom(inner: string): Rgba | undefined {
  const args = colorArgs(inner);
  if (!args) return undefined;
  const h = hueOf(args[0] as string);
  // A plain number counts as a percentage (CSS Color 4 modern syntax).
  const sat = numberOrPercent(args[1] as string, 100);
  const light = numberOrPercent(args[2] as string, 100);
  const a = alphaOf(args[3]);
  if (![h, sat, light, a].every(Number.isFinite)) return undefined;
  const s = clamp(sat, 0, 100) / 100;
  const l = clamp(light, 0, 100) / 100;
  const hue = ((h % 360) + 360) % 360;
  const k = (n: number) => (n + hue / 30) % 12;
  const f = (n: number) =>
    l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: 255 * f(0), g: 255 * f(8), b: 255 * f(4), a: clamp(a, 0, 1) };
}

/**
 * Pure: a color written as one literal: hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklch()`,
 * `oklab()` or `color(srgb …)`, in the legacy comma or the modern space syntax. Undefined for
 * anything else: keywords, `var()`, `color-mix()`, other color spaces and values with more than
 * one function (the whole value must be the color).
 */
export function parseTokenColor(value: string): Rgba | undefined {
  const v = value.trim().toLowerCase();
  if (!v || v.length > MAX_TOKEN_VALUE) return undefined;
  if (v.startsWith('#')) return parseHexColor(v);
  const open = v.indexOf('(');
  if (open < 1 || !v.endsWith(')') || v.indexOf('(', open + 1) >= 0) return undefined;
  const fn = v.slice(0, open).trim();
  const inner = v.slice(open + 1, -1);
  if (fn === 'rgb' || fn === 'rgba') return rgbFrom(inner);
  if (fn === 'hsl' || fn === 'hsla') return hslFrom(inner);
  if (fn === 'oklch' || fn === 'oklab' || fn === 'color') {
    const c = parseColor(v);
    return c && [c.r, c.g, c.b, c.a].every(Number.isFinite) ? c : undefined;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Definitions: CSS custom properties and Sass variables
// ---------------------------------------------------------------------------------------------

const isNameChar = (c: string | undefined): boolean =>
  c !== undefined &&
  ((c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    c === '-' ||
    c === '_' ||
    c.charCodeAt(0) > 127);

function countLines(text: string, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/** The index just past a quoted string starting at `i` (or at the line break that ends it). */
function skipString(text: string, i: number, end: number): number {
  const quote = text[i];
  let k = i + 1;
  while (k < end) {
    const c = text[k];
    if (c === '\\') k += 2;
    else if (c === quote) return k + 1;
    else if (c === '\n') return k;
    else k++;
  }
  return end;
}

const FLAGS = ['!important', '!default', '!global'];

/** The value without trailing `!important` / `!default` / `!global` flags, trimmed. */
function cleanValue(raw: string): string {
  let v = raw.trim();
  for (let changed = true; changed;) {
    changed = false;
    const lower = v.toLowerCase();
    for (const flag of FLAGS) {
      if (lower.endsWith(flag)) {
        v = v.slice(0, -flag.length).trim();
        changed = true;
      }
    }
  }
  return v;
}

interface Declaration {
  name: string;
  value: string;
  end: number;
}

/**
 * A `--name: value` or `$name: value` declaration starting at `start`, ending before the `;` or
 * `}` outside parentheses and strings (or at the line break, for indented Sass).
 */
function readDeclaration(
  text: string,
  start: number,
  end: number,
  prefix: number,
  indented: boolean,
): Declaration | undefined {
  let j = start + prefix;
  while (j < end && isNameChar(text[j])) j++;
  if (j === start + prefix || j - start > MAX_TOKEN_NAME) return undefined;
  const name = text.slice(start, j);
  let k = j;
  while (k < end && (text[k] === ' ' || text[k] === '\t')) k++;
  if (text[k] !== ':') return undefined;
  k++;
  const from = k;
  let depth = 0;
  while (k < end) {
    const c = text[k];
    if (c === '"' || c === "'") {
      k = skipString(text, k, end);
      continue;
    }
    if (c === '/' && text[k + 1] === '*') {
      const close = text.indexOf('*/', k + 2);
      k = close < 0 ? end : close + 2;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === ';' || c === '}' || c === '{')) break;
    // A Sass line comment after the value (`$x: #777 // muted`); `//` in a URL sits in `url(…)`.
    else if (depth === 0 && c === '/' && text[k + 1] === '/') break;
    else if (indented && c === '\n') break;
    k++;
  }
  return { name, value: cleanValue(text.slice(from, k)), end: k };
}

export interface CssTokenOptions {
  /** Also read Sass `$name: value` variables. */
  scss?: boolean;
  /** Indented Sass syntax (`.sass`): a line break ends a declaration. */
  indented?: boolean;
  /** Lines before `text` in its file (for `<style>` blocks). */
  lineOffset?: number;
}

/**
 * Pure: the custom property (and, with `scss`, Sass variable) definitions in a style sheet. A
 * definition counts only at the start of a declaration (after `{`, `;`, `}` or the start of the
 * text), so `var(--x)` uses and `--x` inside selectors or strings are not definitions. Comments
 * and strings are skipped. Linear in the text.
 */
export function cssTokenDefinitions(
  text: string,
  file: string,
  options: CssTokenOptions = {},
): TokenDefinition[] {
  const out: TokenDefinition[] = [];
  const scss = options.scss ?? false;
  const indented = options.indented ?? false;
  const end = Math.min(text.length, MAX_TOKEN_FILE_CHARS);
  let line = 1 + (options.lineOffset ?? 0);
  let boundary = true;
  let i = 0;
  while (i < end && out.length < MAX_TOKENS_PER_FILE) {
    const c = text[i] as string;
    if (c === '\n') {
      line++;
      i++;
      if (indented) boundary = true;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
      i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const stop = close < 0 ? end : Math.min(end, close + 2);
      line += countLines(text, i, stop);
      i = stop;
      continue;
    }
    if (c === '/' && text[i + 1] === '/' && scss) {
      const nl = text.indexOf('\n', i);
      i = nl < 0 ? end : nl;
      continue;
    }
    if (c === '"' || c === "'") {
      const stop = skipString(text, i, end);
      line += countLines(text, i, stop);
      i = stop;
      boundary = false;
      continue;
    }
    const custom = c === '-' && text[i + 1] === '-';
    if (boundary && (custom || (scss && c === '$'))) {
      const decl = readDeclaration(text, i, end, custom ? 2 : 1, indented);
      if (decl) {
        out.push({
          name: decl.name,
          file,
          line,
          value: decl.value,
          format: custom ? 'css' : 'scss',
        });
        line += countLines(text, i, decl.end);
        i = decl.end;
        boundary = false;
        continue;
      }
    }
    boundary = c === '{' || c === ';' || c === '}';
    i++;
  }
  return out;
}

/** Pure: the contents of each `<style>` element of an HTML-like file, with the lines before it. */
export function styleBlocks(text: string): { text: string; lineOffset: number }[] {
  // ASCII-only lower case keeps every index the same as in `text` (`toLowerCase` can change the
  // length of some non-ASCII text).
  const lower = text
    .slice(0, MAX_TOKEN_FILE_CHARS)
    .replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
  const out: { text: string; lineOffset: number }[] = [];
  let from = 0;
  let line = 0;
  let counted = 0;
  while (out.length < 100) {
    const open = lower.indexOf('<style', from);
    if (open < 0) break;
    const after = lower[open + 6];
    const gt = lower.indexOf('>', open);
    if (gt < 0) break;
    if (after !== '>' && after !== ' ' && after !== '\t' && after !== '\n' && after !== '\r') {
      from = gt + 1;
      continue;
    }
    const close = lower.indexOf('</style', gt + 1);
    const stop = close < 0 ? lower.length : close;
    line += countLines(lower, counted, gt + 1);
    counted = gt + 1;
    out.push({ text: text.slice(gt + 1, stop), lineOffset: line });
    from = stop;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Definitions: W3C Design Tokens JSON
// ---------------------------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A JSON token's color value as a CSS color or an alias, or undefined. */
function jsonColorValue(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw.trim();
  if (!isRecord(raw)) return undefined;
  const alpha = typeof raw['alpha'] === 'number' ? clamp(raw['alpha'], 0, 1) : 1;
  const hex = raw['hex'];
  if (typeof hex === 'string' && parseHexColor(hex.trim().toLowerCase())) {
    const h = hex.trim().toLowerCase();
    return alpha < 1 && h.length === 7 ? `${h}${hex2(alpha * 255)}` : h;
  }
  const comps = raw['components'];
  if (
    raw['colorSpace'] === 'srgb' &&
    Array.isArray(comps) &&
    comps.length === 3 &&
    comps.every((c) => typeof c === 'number' && Number.isFinite(c))
  ) {
    const [r, g, b] = (comps as number[]).map((c) => Math.round(clamp(c, 0, 1) * 255));
    return alpha < 1 ? `rgb(${r} ${g} ${b} / ${alpha})` : `rgb(${r} ${g} ${b})`;
  }
  return undefined;
}

/**
 * Pure: the color tokens of a W3C Design Tokens file: every object with a `$value` whose `$type`
 * (its own, or inherited from a group) is `color` or unset, named by its path (`color.text.muted`).
 * The older Style Dictionary form (`value` instead of `$value`) is read too. Values are hex or CSS
 * color strings, aliases (`{color.gray.500}`), or the 2025 color object (`hex`, or `srgb`
 * `components`). Undefined input or invalid JSON gives no tokens.
 */
export function jsonTokenDefinitions(text: string, file: string): TokenDefinition[] {
  if (text.length > MAX_TOKEN_FILE_CHARS) return [];
  const parsed = parseJsonWithLines(text);
  if (!parsed || !isRecord(parsed.value)) return [];
  const out: TokenDefinition[] = [];
  const typeOf = (node: Record<string, unknown>, inherited: string | undefined) => {
    const t = node['$type'] ?? node['type'];
    return typeof t === 'string' ? t : inherited;
  };
  const walk = (
    node: Record<string, unknown>,
    path: string[],
    type: string | undefined,
    depth: number,
  ) => {
    if (depth > 32) return;
    const lines = parsed.lines.get(node);
    for (const key of Object.keys(node)) {
      if (out.length >= MAX_TOKENS_PER_FILE) return;
      if (key.startsWith('$')) continue;
      const child = node[key];
      if (!isRecord(child)) continue;
      const childType = typeOf(child, type);
      const legacy = child['value'];
      const raw =
        '$value' in child
          ? child['$value']
          : typeof legacy === 'string' ||
              (isRecord(legacy) && ('hex' in legacy || 'colorSpace' in legacy))
            ? legacy
            : undefined;
      if (raw !== undefined) {
        if (childType !== undefined && childType !== 'color') continue;
        const value = jsonColorValue(raw);
        const name = [...path, key].join('.');
        if (value !== undefined && name.length <= MAX_TOKEN_NAME)
          out.push({ name, file, line: lines?.get(key) ?? 1, value, format: 'json' });
        continue;
      }
      walk(child, [...path, key], childType, depth + 1);
    }
  };
  walk(parsed.value, [], typeOf(parsed.value, undefined), 0);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

/** Extensions read for token definitions. */
export const TOKEN_FILE_EXTENSIONS = [
  'css',
  'scss',
  'sass',
  'less',
  'pcss',
  'postcss',
  'vue',
  'svelte',
  'astro',
  'html',
  'json',
  'tokens',
] as const;

const extOf = (file: string) => file.slice(file.lastIndexOf('.') + 1).toLowerCase();

/**
 * Pure: whether a repo file may hold token definitions. Style sheets and components always; JSON
 * only when it is named as a token file (`tokens.json`, `*.tokens.json`) or sits in a `tokens` or
 * `design-tokens` folder, so `package.json` and other config are never read as tokens.
 */
export function isTokenFile(file: string): boolean {
  const ext = extOf(file);
  if (!(TOKEN_FILE_EXTENSIONS as readonly string[]).includes(ext)) return false;
  if (ext !== 'json') return true;
  const parts = file.toLowerCase().split('/');
  const base = parts[parts.length - 1] as string;
  if (base === 'tokens.json' || base.endsWith('.tokens.json')) return true;
  return parts.slice(0, -1).some((d) => d === 'tokens' || d === 'design-tokens');
}

/** Pure: the token definitions in one file, read by its extension. */
export function tokenDefinitionsOf(text: string, file: string): TokenDefinition[] {
  const ext = extOf(file);
  if (ext === 'json' || ext === 'tokens') return jsonTokenDefinitions(text, file);
  if (ext === 'vue' || ext === 'svelte' || ext === 'astro' || ext === 'html') {
    return styleBlocks(text).flatMap((b) =>
      cssTokenDefinitions(b.text, file, { scss: true, lineOffset: b.lineOffset }),
    );
  }
  return cssTokenDefinitions(text, file, {
    scss: ext === 'scss' || ext === 'sass',
    indented: ext === 'sass',
  });
}

// ---------------------------------------------------------------------------------------------
// Index and aliases
// ---------------------------------------------------------------------------------------------

/**
 * Pure: the token an alias value points at: `var(--name)` or `var(--name, fallback)` (the whole
 * value), `$name`, or `{path.to.token}`. Undefined for anything else.
 */
export function aliasOf(value: string): { name: string; fallback?: string } | undefined {
  const v = value.trim();
  if (v.length > MAX_TOKEN_VALUE) return undefined;
  if (v.startsWith('{') && v.endsWith('}')) {
    const name = v.slice(1, -1).trim();
    return name && !name.includes('{') && !name.includes('}') ? { name } : undefined;
  }
  if (v.startsWith('$'))
    return v.length > 1 && [...v.slice(1)].every(isNameChar) ? { name: v } : undefined;
  if (v.slice(0, 4).toLowerCase() !== 'var(' || !v.endsWith(')')) return undefined;
  const inner = v.slice(4, -1);
  const comma = inner.indexOf(',');
  const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
  if (!name.startsWith('--') || name.length < 3 || ![...name.slice(2)].every(isNameChar))
    return undefined;
  return comma < 0 ? { name } : { name, fallback: inner.slice(comma + 1).trim() };
}

interface Resolution {
  colors: string[];
  via: string[];
}

const NONE: Resolution = { colors: [], via: [] };

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * Pure: indexes definitions by name and by the colors they resolve to, following aliases (with
 * cycles and depth bounded). A name defined more than once (a dark theme, a second file) resolves
 * to every color its definitions have.
 */
export function buildDesignTokenIndex(
  definitions: readonly TokenDefinition[],
  truncated = false,
): DesignTokenIndex {
  const defs = definitions.slice(0, MAX_TOKENS);
  const named = new Map<string, TokenDefinition[]>();
  for (const d of defs) push(named, d.name, d);
  const memo = new Map<string, Resolution>();
  const active = new Set<string>();

  const resolveValue = (value: string, depth: number): Resolution => {
    const color = parseTokenColor(value);
    if (color) return { colors: [colorKey(color)], via: [] };
    if (depth >= MAX_ALIAS_DEPTH) return NONE;
    const alias = aliasOf(value);
    if (!alias) return NONE;
    const target = resolveName(alias.name, depth + 1);
    if (target.colors.length) return { colors: target.colors, via: [alias.name, ...target.via] };
    return alias.fallback !== undefined ? resolveValue(alias.fallback, depth + 1) : NONE;
  };

  const resolveName = (name: string, depth: number): Resolution => {
    const known = memo.get(name);
    if (known) return known;
    if (active.has(name)) return NONE;
    active.add(name);
    const colors = new Set<string>();
    let via: string[] | undefined;
    for (const d of named.get(name) ?? []) {
      const r = resolveValue(d.value, depth);
      if (!r.colors.length) continue;
      for (const c of r.colors) colors.add(c);
      via ??= r.via;
    }
    active.delete(name);
    const out = { colors: [...colors], via: via ?? [] };
    memo.set(name, out);
    return out;
  };

  const byName = new Map<string, DesignToken[]>();
  const byColor = new Map<string, DesignToken[]>();
  for (const d of defs) {
    const r = resolveValue(d.value, 0);
    const token: DesignToken = { ...d, colors: r.colors, via: r.via.slice(0, MAX_ALIAS_DEPTH) };
    push(byName, d.name, token);
    for (const c of r.colors) push(byColor, c, token);
  }
  return {
    byName,
    byColor,
    size: defs.length,
    truncated: truncated || definitions.length > defs.length,
  };
}

export interface LoadDesignTokensOptions {
  /** Repo-relative folders to read (default: the whole repo, without ignored folders). */
  dirs?: readonly string[];
  /** Most files listed (default 5000). */
  maxFiles?: number;
  /** Files larger than this are skipped (default 512 KB). */
  maxFileBytes?: number;
}

/**
 * Reads every token definition in the repo (style sheets, components' `<style>` blocks and token
 * JSON files; `node_modules`, build output and dot folders are skipped) and indexes them. Never
 * throws: unreadable files are skipped.
 */
export async function loadDesignTokens(
  root: string,
  options: LoadDesignTokensOptions = {},
): Promise<DesignTokenIndex> {
  const listed = await listSourceFiles(root, options.dirs ?? ['.'], {
    extensions: TOKEN_FILE_EXTENSIONS,
    maxFiles: options.maxFiles ?? 5000,
    maxFileBytes: options.maxFileBytes ?? 512 * 1024,
  }).catch(() => ({ files: [] as string[], truncated: false, tooLarge: [] as string[] }));
  const defs: TokenDefinition[] = [];
  for (const file of listed.files) {
    if (defs.length >= MAX_TOKENS) break;
    if (!isTokenFile(file)) continue;
    const text = await readFile(join(root, file), 'utf-8').catch(() => undefined);
    if (text !== undefined) defs.push(...tokenDefinitionsOf(text, file));
  }
  return buildDesignTokenIndex(defs, listed.truncated || defs.length > MAX_TOKENS);
}

/** A loader that reads the repo's tokens once, on first use, and shares the result. */
export function createDesignTokenLoader(
  root: string,
  options: LoadDesignTokensOptions = {},
): () => Promise<DesignTokenIndex> {
  let loaded: Promise<DesignTokenIndex> | undefined;
  return () => (loaded ??= loadDesignTokens(root, options));
}

// ---------------------------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------------------------

/** axe's contrast rules (engine-static): the colors are in axe's message. */
export const STATIC_CONTRAST_RULES: ReadonlySet<string> = new Set([
  'static/color-contrast',
  'static/color-contrast-enhanced',
]);

/** engine-visual's contrast rules whose evidence has the failing color (`color`, `colorRule`). */
export const VISUAL_CONTRAST_RULES: ReadonlySet<string> = new Set([
  'visual/contrast-over-background',
  'visual/generated-text-contrast',
  'visual/placeholder-contrast',
  'visual/symbol-contrast',
  'visual/hover-focus-text-contrast',
  'visual/non-text-contrast',
]);

/** Pure: whether a finding is a contrast finding whose failing color can name a token. */
export const isDesignTokenCandidate = (f: Pick<Finding, 'ruleId'>): boolean =>
  STATIC_CONTRAST_RULES.has(f.ruleId) || VISUAL_CONTRAST_RULES.has(f.ruleId);

/** The `#rrggbb` after `label` in axe's message (`foreground color: #777777`), or undefined. */
function hexAfter(message: string, label: string): string | undefined {
  const lower = message.toLowerCase();
  const at = lower.indexOf(label);
  if (at < 0) return undefined;
  const start = at + label.length;
  const hex = lower.slice(start, start + 7);
  return hex.length === 7 && parseHexColor(hex) ? hex : undefined;
}

/** The failing color of a contrast finding, the part it paints and the token its rule uses. */
export interface FailingColor {
  /** Absent when only the declaration that sets it is known. */
  color?: string;
  part: ColorPart;
  /** The custom property the CSS rule sets the color with (`var(--name)`), when it does. */
  reference?: string;
}

/**
 * Pure: the failing color of a contrast finding, or undefined.
 * - `static/color-contrast`: the foreground color in axe's message (`foreground color: #777777`);
 *   the background color when the suggestion is for the background (`suggestedFor`).
 * - engine-visual: `evidence.data.color` (the computed color), else a literal
 *   `evidence.data.colorRule.value`; and the custom property that value references. A field
 *   boundary finding (`visual/non-text-contrast`) names only the declaration: with
 *   `border-color: var(--name)` it has a reference and no color.
 */
export function failingColorOf(
  f: Pick<Finding, 'ruleId' | 'message' | 'evidence'>,
): FailingColor | undefined {
  const data = f.evidence.data ?? {};
  if (STATIC_CONTRAST_RULES.has(f.ruleId)) {
    const background = data['suggestedFor'] === 'background';
    const hex = hexAfter(f.message, background ? 'background color: ' : 'foreground color: ');
    return hex ? { color: hex, part: background ? 'background' : 'text' } : undefined;
  }
  if (!VISUAL_CONTRAST_RULES.has(f.ruleId)) return undefined;
  const rule = isRecord(data['colorRule']) ? data['colorRule'] : undefined;
  const declared = typeof rule?.['value'] === 'string' ? rule['value'] : undefined;
  const computed = typeof data['color'] === 'string' ? data['color'] : undefined;
  const parsed =
    (computed ? parseTokenColor(computed) : undefined) ??
    (declared ? parseTokenColor(declared) : undefined);
  const alias = declared ? aliasOf(declared) : undefined;
  const reference = alias?.name.startsWith('--') ? alias.name : undefined;
  if (!parsed && !reference) return undefined;
  const part: ColorPart =
    f.ruleId === 'visual/placeholder-contrast'
      ? 'placeholder'
      : f.ruleId === 'visual/non-text-contrast'
        ? 'border'
        : 'text';
  return {
    ...(parsed ? { color: colorKey(parsed) } : {}),
    part,
    ...(reference ? { reference } : {}),
  };
}

const refOf = (t: DesignToken): DesignTokenRef => ({
  name: t.name,
  file: t.file,
  line: t.line,
  value: t.value.length > 120 ? `${t.value.slice(0, 119)}…` : t.value,
  format: t.format,
  ...(t.via.length ? { via: t.via } : {}),
});

const byPlace = (a: DesignToken, b: DesignToken) =>
  a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line;

/**
 * Pure: the design tokens behind a contrast finding's failing color, or undefined.
 * - The CSS rule uses `var(--name)` and the repo defines `--name`: that token (its definitions
 *   with the failing color, or all of them when none has it or the color isn't known, as in a
 *   theme the repo sets elsewhere). A referenced token the repo doesn't define gives nothing: the element uses it, so
 *   another token with the same value would be the wrong one to name.
 * - Otherwise every token whose color is the failing color: aliases first (the semantic names,
 *   such as `--color-text-muted: var(--gray-500)`), then by file and line, at most
 *   MAX_TOKENS_LISTED, with `total` counting all of them.
 */
export function matchDesignTokens(
  f: Pick<Finding, 'ruleId' | 'message' | 'evidence'>,
  index: DesignTokenIndex,
): DesignTokenMatch | undefined {
  const failing = failingColorOf(f);
  if (!failing) return undefined;
  const { color, part } = failing;
  const colored = color ? { color } : {};
  if (failing.reference) {
    const defs = index.byName.get(failing.reference);
    if (!defs?.length) return undefined;
    const same = color ? defs.filter((d) => d.colors.includes(color)) : [];
    const list = [...(same.length ? same : defs)].sort(byPlace);
    return {
      ...colored,
      part,
      match: 'reference',
      tokens: list.slice(0, MAX_TOKENS_LISTED).map(refOf),
      total: list.length,
    };
  }
  if (!color) return undefined;
  const hits = index.byColor.get(color);
  if (!hits?.length) return undefined;
  const list = [...hits].sort(
    (a, b) => Number(b.via.length > 0) - Number(a.via.length > 0) || byPlace(a, b),
  );
  return {
    color,
    part,
    match: 'value',
    tokens: list.slice(0, MAX_TOKENS_LISTED).map(refOf),
    total: list.length,
  };
}

const where = (t: DesignTokenRef) =>
  `\`${t.name}\` in ${t.file}:${t.line}${t.via?.length ? ` (an alias of \`${t.via[t.via.length - 1]}\`)` : ''}`;

const listOf = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * Pure: the fix sentence for a token match. `suggested` is the finding's suggested passing color
 * for the same part, when it has one. Never claims the page passes.
 */
export function designTokenFix(m: DesignTokenMatch, suggested?: string): string {
  const what = `${m.part} color${m.color ? ` ${m.color}` : ''}`;
  const then = suggested ? `; the suggested passing color is ${suggested}` : '';
  const first = m.tokens[0];
  if (!first) return '';
  if (m.match === 'reference') {
    const defined =
      m.tokens.length === 1
        ? where(first)
        : `\`${first.name}\`, defined in ${listOf(m.tokens.map((t) => `${t.file}:${t.line}`))}`;
    return `The ${what} comes from the design token ${defined}${then}. Change the token, not this one element, if it is meant for this use: every element that uses it gets the fix.`;
  }
  if (m.total === 1)
    return `The ${what} is the value of the design token ${where(first)}${then}. If this element's color comes from that token, change the token, not this one element: every element that uses it gets the fix.`;
  const shown = m.total > m.tokens.length ? ` (the first ${m.tokens.length} are listed)` : '';
  return `The ${what} is the value of ${m.total} design tokens${shown}: ${listOf(m.tokens.map(where))}${then}. If this element's color comes from one of them, change that token, not this one element: every element that uses it gets the fix.`;
}

/**
 * Pure: the finding with `evidence.data.designTokens` set and the token sentence added to its fix,
 * when its failing color comes from a design token. Id, tier, target and message are unchanged.
 * A finding that already names its tokens is returned as it is.
 */
export function withDesignTokens(f: Finding, index: DesignTokenIndex | undefined): Finding {
  if (!index || !index.size || f.evidence.data?.['designTokens'] !== undefined) return f;
  const match = matchDesignTokens(f, index);
  if (!match) return f;
  const data = f.evidence.data ?? {};
  const suggestedFor = data['suggestedFor'] === 'background' ? 'background' : undefined;
  const samepart = match.part === 'background' ? suggestedFor === 'background' : !suggestedFor;
  const suggested =
    samepart && typeof data['suggestedColor'] === 'string' ? data['suggestedColor'] : undefined;
  const sentence = designTokenFix(match, suggested);
  return {
    ...f,
    fix: f.fix ? `${f.fix} ${sentence}` : sentence,
    evidence: { ...f.evidence, data: { ...data, designTokens: match } },
  };
}
