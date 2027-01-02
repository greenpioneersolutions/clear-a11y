import { foldCase, MIN_REDACT_LENGTH, REDACTED, type RedactionSet } from '@clear-a11y/core';

/**
 * Encoded copies of typed values (#565, ADR 0036 section 4). A hostile page that has seen a value
 * typed into it can hand it back encoded: a patched `outerHTML` getter or `getAttribute('id')`
 * makes axe-core report `#LEAK-<base64>` as a selector or in evidence markup, and a page can write
 * the encoding into its own ids and attributes. The core redaction set matches the value as typed
 * and in the forms a page shows it without trying (URL-, HTML- and CSS-escaped). This adds the
 * encodings a page has to choose: base64, hex, every byte percent-encoded, numeric HTML entities
 * and JavaScript string escapes. It runs on the way out, over every string of the result.
 */

/**
 * Shortest encoded needle matched. An encoding this long is already unlikely to turn up in
 * ordinary text by chance (8 base64 characters are 48 bits; 8 hex digits are 32), and it lets the
 * hex of a 4-character value (the core minimum) through while keeping base64 fragments of short
 * values out. See docs/decisions/2027-01-01-redact-encoded-typed-values.md.
 */
export const MIN_ENCODED_NEEDLE_LENGTH = 8;

/**
 * How far a match is widened before it is replaced. A base64 match widens to the whole run of
 * base64 characters around it (the characters at its edges mix bits of the value with bits of
 * the text around it), and a hex match to the whole run of hex digits (a value at an odd nibble).
 */
export type EncodedNeedleKind = 'base64' | 'hex' | 'exact';

export interface EncodedNeedle {
  /** The text searched for: case-folded (`foldCase`) when `caseSensitive` is false. */
  readonly text: string;
  readonly kind: EncodedNeedleKind;
  /** Base64 is matched as written; hex, percent, entity and escape forms ignore case. */
  readonly caseSensitive: boolean;
}

/** `value` as UTF-8 bytes (what `TextEncoder`, `encodeURIComponent` and most pages use). */
function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/**
 * `value` as one byte per code unit, as `btoa` reads it, when that differs from UTF-8 (a value with
 * characters from U+0080 to U+00FF and none above). Undefined otherwise. Pure.
 */
function latin1Bytes(value: string): Uint8Array | undefined {
  let wide = false;
  const out = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c > 0xff) return undefined;
    if (c > 0x7f) wide = true;
    out[i] = c;
  }
  return wide ? out : undefined;
}

/**
 * The part of the base64 of `bytes` that stays the same wherever the bytes sit in a longer
 * base64 string, for the alignment `offset` (0, 1 or 2 bytes before them). The bytes are encoded
 * after `offset` filler bytes; characters that carry any filler bits (the first 0, 2 or 3) are
 * dropped, and so is a last character that carries bits of whatever follows. No padding. Pure.
 */
export function base64StableCore(bytes: Uint8Array, offset: 0 | 1 | 2, urlSafe = false): string {
  const padded = new Uint8Array(bytes.length + offset);
  padded.set(bytes, offset);
  let encoded = Buffer.from(padded).toString('base64');
  while (encoded.endsWith('=')) encoded = encoded.slice(0, -1);
  if (urlSafe) encoded = encoded.replace(/\+/g, '-').replace(/\//g, '_');
  const start = [0, 2, 3][offset] ?? 0;
  const end = padded.length % 3 === 0 ? encoded.length : encoded.length - 1;
  return end > start ? encoded.slice(start, end) : '';
}

/** The base64 needles for `bytes`: three alignments, standard and URL-safe alphabets. Pure. */
function base64Needles(bytes: Uint8Array): string[] {
  const out: string[] = [];
  for (const offset of [0, 1, 2] as const) {
    const standard = base64StableCore(bytes, offset);
    out.push(standard, base64StableCore(bytes, offset, true));
    if (!/[+/]/.test(standard)) continue;
    // In a selector built from an id that holds it, `CSS.escape` puts a backslash before `+`
    // and `/` (doubled when the selector is quoted in a JSON or JavaScript string), and a URL
    // component percent-encodes them.
    const escaped = standard.replace(/[+/]/g, (c) => `\\${c}`);
    out.push(escaped, escaped.replace(/\\/g, '\\\\'));
    out.push(standard.replace(/\+/g, '%2B').replace(/\//g, '%2F'));
  }
  return out;
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');
const hex4 = (n: number) => n.toString(16).padStart(4, '0');

/**
 * Every encoded needle for the values of a redaction set, built once per run. Values shorter
 * than `MIN_REDACT_LENGTH` (4) are skipped, as the core set skips them in free text, and so is
 * any needle shorter than `MIN_ENCODED_NEEDLE_LENGTH` (8). Pure.
 */
export function encodedNeedles(values: readonly string[]): EncodedNeedle[] {
  const byKey = new Map<string, EncodedNeedle>();
  const add = (text: string, kind: EncodedNeedleKind, caseSensitive: boolean) => {
    if (text.length < MIN_ENCODED_NEEDLE_LENGTH) return;
    const needle = caseSensitive ? text : foldCase(text);
    const key = `${caseSensitive ? 's' : 'i'}:${needle}`;
    if (!byKey.has(key)) byKey.set(key, { text: needle, kind, caseSensitive });
  };
  for (const value of new Set(values)) {
    if (value.length < MIN_REDACT_LENGTH) continue;
    const utf8 = utf8Bytes(value);
    const latin1 = latin1Bytes(value);
    for (const bytes of latin1 ? [utf8, latin1] : [utf8]) {
      for (const needle of base64Needles(bytes)) add(needle, 'base64', true);
      // Hex, in either case (matched ignoring case).
      add(Array.from(bytes, hex2).join(''), 'hex', false);
    }
    // Every byte percent-encoded (`%68%75...`), not only the characters a URL needs encoded.
    // The component form (`encodeURIComponent`) is one of the core set's own forms.
    add(Array.from(utf8, (b) => `%${hex2(b)}`).join(''), 'exact', false);
    // Numeric HTML entities, per code point, decimal and hex, also with the `&` escaped once
    // more (`&amp;#104;`), as `outerHTML` writes an attribute that holds them. The core set
    // decodes entities before matching, so it finds the single-escaped forms too.
    const codePoints = Array.from(value, (ch) => ch.codePointAt(0) ?? 0);
    const decimal = codePoints.map((c) => `&#${c};`).join('');
    const hexEntities = codePoints.map((c) => `&#x${c.toString(16)};`).join('');
    for (const form of [decimal, hexEntities]) {
      add(form, 'exact', false);
      add(form.replace(/&/g, '&amp;'), 'exact', false);
    }
    // JavaScript and JSON string escapes: `\uXXXX` per UTF-16 code unit (also with the backslash
    // doubled, as a JSON string that quotes one shows it), `\u{X}` per code point, and `\xXX`
    // when every code unit fits in a byte.
    const units = Array.from({ length: value.length }, (_, i) => value.charCodeAt(i));
    const uEscapes = units.map((c) => `\\u${hex4(c)}`).join('');
    add(uEscapes, 'exact', false);
    add(uEscapes.replace(/\\/g, '\\\\'), 'exact', false);
    add(codePoints.map((c) => `\\u{${c.toString(16)}}`).join(''), 'exact', false);
    if (units.every((c) => c <= 0xff))
      add(units.map((c) => `\\x${hex2(c)}`).join(''), 'exact', false);
  }
  // Longer needles first, so the widest match at a position is the one kept.
  return [...byKey.values()].sort((a, b) => b.text.length - a.text.length);
}

/** A character of a base64 run as it appears in text: both alphabets, CSS escapes, `%XX`. */
function isBase64RunChar(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) || // 0-9
    (code >= 0x41 && code <= 0x5a) || // A-Z
    (code >= 0x61 && code <= 0x7a) || // a-z
    code === 0x2b || // +
    code === 0x2f || // /
    code === 0x2d || // -
    code === 0x5f || // _
    code === 0x5c || // backslash
    code === 0x25 // %
  );
}

function isHexDigit(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x46) ||
    (code >= 0x61 && code <= 0x66)
  );
}

/** Text that ends with an ellipsis: a snippet cut at a length cap. */
const ELLIPSES = ['…', '...'];

/**
 * `[start, end)` widened for a needle of `kind`: over the base64 run (and its `=` padding) or the
 * hex run around it. Exact needles stay as they are. Pure.
 */
function widen(
  text: string,
  start: number,
  end: number,
  kind: EncodedNeedleKind,
): [number, number] {
  if (kind === 'exact') return [start, end];
  const inRun = kind === 'base64' ? isBase64RunChar : isHexDigit;
  let s = start;
  while (s > 0 && inRun(text.charCodeAt(s - 1))) s--;
  let e = end;
  while (
    e < text.length &&
    (inRun(text.charCodeAt(e)) || (kind === 'base64' && text.charCodeAt(e) === 0x3d))
  ) {
    e++;
  }
  return [s, e];
}

/**
 * Where a cut-off start of a needle, at least `MIN_ENCODED_NEEDLE_LENGTH` characters of it, ends
 * `core` (the text before its ellipsis), as `[start, kind]`; undefined when none does. Pure.
 */
function cutNeedleStart(
  core: string,
  foldedCore: string,
  needles: readonly EncodedNeedle[],
): [number, EncodedNeedleKind] | undefined {
  const min = MIN_ENCODED_NEEDLE_LENGTH;
  if (core.length < min) return undefined;
  let best: [number, EncodedNeedleKind] | undefined;
  for (const n of needles) {
    const hay = n.caseSensitive ? core : foldedCore;
    const last = hay.slice(-min);
    for (let j = n.text.indexOf(last); j >= 0; j = n.text.indexOf(last, j + 1)) {
      const k = j + min;
      if (k > hay.length) break;
      if (hay.endsWith(n.text.slice(0, k))) {
        const start = hay.length - k;
        if (best === undefined || start < best[0]) best = [start, n.kind];
      }
    }
  }
  return best;
}

/**
 * `text` with every match of `needles` replaced by `[redacted]`: base64 and hex matches widened
 * to their whole run, overlapping matches merged into one. A text cut at a length cap (it ends
 * with an ellipsis) whose end is the start of a needle, 8 characters of it or more, has that end
 * replaced too. One `indexOf` loop per needle over the text and its case-folded copy; no regex is
 * built from a value. Pure.
 */
export function redactEncoded(text: string, needles: readonly EncodedNeedle[]): string {
  const shortest = needles[needles.length - 1]?.text.length;
  if (shortest === undefined || text.length < shortest) return text;
  const folded = foldCase(text);
  const ranges: [number, number][] = [];
  for (const n of needles) {
    const hay = n.caseSensitive ? text : folded;
    for (let i = hay.indexOf(n.text); i >= 0;) {
      const range = widen(text, i, i + n.text.length, n.kind);
      ranges.push(range);
      // A base64 or hex needle is made only of its run's characters, so any later match that
      // starts inside this run lies inside it too: go on after the run, so a text of repeated
      // copies is widened once, not once per copy. Exact matches may overlap: go on by one.
      i = hay.indexOf(n.text, n.kind === 'exact' ? i + 1 : range[1]);
    }
  }
  const ellipsis = ELLIPSES.find((e) => text.endsWith(e));
  if (ellipsis) {
    const coreEnd = text.length - ellipsis.length;
    const cut = cutNeedleStart(text.slice(0, coreEnd), folded.slice(0, coreEnd), needles);
    if (cut) ranges.push([widen(text, cut[0], coreEnd, cut[1])[0], coreEnd]);
  }
  if (ranges.length === 0) return text;
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '';
  let plainStart = 0;
  let current: [number, number] | undefined;
  for (const range of ranges) {
    if (current && range[0] <= current[1]) {
      current[1] = Math.max(current[1], range[1]);
      continue;
    }
    if (current) {
      out += text.slice(plainStart, current[0]) + REDACTED;
      plainStart = current[1];
    }
    current = [range[0], range[1]];
  }
  if (current) {
    out += text.slice(plainStart, current[0]) + REDACTED;
    plainStart = current[1];
  }
  return out + text.slice(plainStart);
}

/** Sets that already redact encoded forms, and the encoded set built for each plain one. */
const encodedSets = new WeakSet<RedactionSet>();
const encodedFor = new WeakMap<RedactionSet, RedactionSet>();

/**
 * `redaction` that also replaces encoded copies of its values (`encodedNeedles`): each string
 * goes through the core set's `redact`, then `redactEncoded`. The needles are built once per set
 * and the result is cached, so calling this again with either set is cheap and returns the same
 * set. Pure apart from that cache.
 */
export function withEncodedForms(redaction: RedactionSet): RedactionSet {
  if (encodedSets.has(redaction)) return redaction;
  const known = encodedFor.get(redaction);
  if (known) return known;
  const needles = encodedNeedles(redaction.fieldValues);
  let out: RedactionSet = redaction;
  if (needles.length > 0) {
    const redact = (text: string) => redactEncoded(redaction.redact(text), needles);
    out = {
      fieldValues: redaction.fieldValues,
      shortPlaceholders: redaction.shortPlaceholders,
      redact,
      redactDeep: <T>(value: T): T => walk(value, redact, new WeakMap()) as T,
    };
  }
  encodedSets.add(out);
  encodedFor.set(redaction, out);
  return out;
}

/** Strings, arrays and plain objects copied with every string redacted, as the core set walks. */
function walk(
  value: unknown,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): unknown {
  if (typeof value === 'string') return redact(value);
  if (typeof value !== 'object' || value === null) return value;
  const known = seen.get(value);
  if (known !== undefined) return known;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) out.push(walk(item, redact, seen));
    return out;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value)) out[k] = walk(v, redact, seen);
  return out;
}
