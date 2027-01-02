import { foldCase, MIN_REDACT_LENGTH, REDACTED, type RedactionSet } from '@clear-a11y/core';

/**
 * Encoded copies of typed values (#565, ADR 0036 section 4). A hostile page that has seen a value
 * typed into it can hand it back encoded: a patched `outerHTML` getter or `getAttribute('id')`
 * makes axe-core report `#LEAK-<base64>` as a selector or in evidence markup, and a page can write
 * the encoding into its own ids and attributes. The core redaction set matches the value as typed
 * and in the forms a page shows it without trying (URL-, HTML- and CSS-escaped). This adds the
 * encodings a page has to choose, on the way out, over every string of the result:
 *
 * - **base64**, found by decoding: every run of base64 symbols in the text (both alphabets, CSS
 *   escapes and `%2B`/`%2F`/`%3D` read as the character they stand for) is decoded at its four
 *   symbol shifts, and the bytes are searched for the value's UTF-8 and Latin-1 bytes;
 * - **escapes**, found by decoding: numeric HTML entities (also escaped a second time, as
 *   `&amp;#104;`, and with leading zeros), `\uXXXX`, `\u{X}`, `\xXX` and CSS hex escapes (also
 *   with a doubled backslash) and `%XX` are decoded, literal characters kept, and the result searched for the
 *   value (and for its UTF-8 bytes, for percent-encoding);
 * - **hex** of the value's bytes, in either case, searched as it is.
 */

/**
 * Shortest hex needle matched: the hex of a 4-character value (the core minimum). See
 * docs/decisions/2027-01-01-redact-encoded-typed-values.md.
 */
export const MIN_ENCODED_NEEDLE_LENGTH = 8;

/**
 * How many base64 symbols past each end of a decoded match are replaced too (an escape counts as
 * one symbol). The symbols that hold any bit of the value are always replaced; these few more
 * keep a margin without swallowing the rest of a URL path or a selector.
 */
export const BASE64_EDGE_SYMBOLS = 3;

/** Shortest start of a value replaced at the end of a text cut at a length cap (bytes or characters). */
const CUT_MIN = MIN_REDACT_LENGTH;

/** A byte sequence to find, with its KMP failure table, so each search is linear. */
interface BytePattern {
  readonly bytes: Uint8Array;
  readonly fail: Int32Array;
}

/** What `redactEncoded` searches for, built once per run from the values. */
export interface EncodedRedaction {
  /** Case-folded hex of each value's UTF-8 (and Latin-1) bytes, 8 characters or more. */
  readonly hex: readonly string[];
  /** Case-folded texts searched in escape-decoded text: each value, and its UTF-8 bytes as characters. */
  readonly texts: readonly string[];
  /** Each value's UTF-8 (and Latin-1) bytes, searched in decoded base64. */
  readonly bytes: readonly BytePattern[];
}

/** KMP failure table of `p`. Pure. */
function failureTable(p: ArrayLike<number>): Int32Array {
  const fail = new Int32Array(p.length);
  let k = 0;
  for (let i = 1; i < p.length; i++) {
    while (k > 0 && p[i] !== p[k]) k = fail[k - 1] ?? 0;
    if (p[i] === p[k]) k++;
    fail[i] = k;
  }
  return fail;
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

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/**
 * Everything `redactEncoded` searches for, for the values of a redaction set. Values shorter than
 * `MIN_REDACT_LENGTH` (4) are skipped, as the core set skips them in free text. Pure.
 */
export function prepareEncodedRedaction(values: readonly string[]): EncodedRedaction {
  const hex = new Set<string>();
  const texts = new Set<string>();
  const patterns = new Map<string, BytePattern>();
  for (const value of new Set(values)) {
    if (value.length < MIN_REDACT_LENGTH) continue;
    const utf8 = new TextEncoder().encode(value);
    const latin1 = latin1Bytes(value);
    for (const bytes of latin1 ? [utf8, latin1] : [utf8]) {
      const h = Array.from(bytes, hex2).join('');
      if (h.length >= MIN_ENCODED_NEEDLE_LENGTH) hex.add(h);
      if (!patterns.has(h)) patterns.set(h, { bytes, fail: failureTable(bytes) });
    }
    texts.add(foldCase(value));
    // `%XX` decodes to one character per byte, so a percent-encoded UTF-8 value decodes to its
    // bytes as characters.
    texts.add(foldCase(String.fromCharCode(...utf8)));
  }
  return { hex: [...hex], texts: [...texts], bytes: [...patterns.values()] };
}

// ---------------------------------------------------------------------------------------------
// Base64, by decoding
// ---------------------------------------------------------------------------------------------

/** The value of `=` among base64 symbol values (0 to 63). */
const PAD = 64;

/** The base64 value of a character code, both alphabets (`+`/`-` 62, `/`/`_` 63), `PAD` for `=`, or -1. */
function b64Value(c: number): number {
  if (c >= 0x41 && c <= 0x5a) return c - 0x41;
  if (c >= 0x61 && c <= 0x7a) return c - 0x61 + 26;
  if (c >= 0x30 && c <= 0x39) return c - 0x30 + 52;
  if (c === 0x2b || c === 0x2d) return 62;
  if (c === 0x2f || c === 0x5f) return 63;
  if (c === 0x3d) return PAD;
  return -1;
}

function hexValue(c: number): number {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
}

/** Up to `max` hex digits at `i`: `[value, end]`, or undefined when there are fewer than `min`. */
function readHex(text: string, i: number, min: number, max: number): [number, number] | undefined {
  let v = 0;
  let j = i;
  while (j < text.length && j - i < max) {
    const d = hexValue(text.charCodeAt(j));
    if (d < 0) break;
    v = v * 16 + d;
    j++;
  }
  return j - i >= min ? [v, j] : undefined;
}

/**
 * The base64 symbol at `i`, packed as `end * 128 + value` (value 0 to 63, or `PAD` for `=`), or -1:
 * a character of either alphabet or `=`; `%2B`, `%2F` or `%3D` in either case; or a CSS escape of
 * a symbol, with one backslash or two (as a selector quoted in a JSON string shows it): `\+`,
 * `\/`, `\=`, or a hex escape such as `\30 ` (the leading digit `CSS.escape` escapes) with its one
 * optional trailing space. Packed, so reading a long text allocates nothing per symbol. Pure.
 */
function readBase64Symbol(text: string, i: number): number {
  const c = text.charCodeAt(i);
  const direct = b64Value(c);
  if (direct >= 0) return (i + 1) * 128 + direct;
  if (c === 0x25) {
    const h = readHex(text, i + 1, 2, 2);
    if (!h) return -1;
    const v = h[0] === 0x2b ? 62 : h[0] === 0x2f ? 63 : h[0] === 0x3d ? PAD : -1;
    return v >= 0 ? h[1] * 128 + v : -1;
  }
  if (c !== 0x5c) return -1;
  let j = i + 1;
  if (text.charCodeAt(j) === 0x5c) j++;
  const h = readHex(text, j, 1, 6);
  if (h) {
    const v = h[0] <= 0x7f ? b64Value(h[0]) : -1;
    if (v < 0) return -1;
    let end = h[1];
    const next = text.charCodeAt(end);
    if (next === 0x20 || next === 0x09 || next === 0x0a) end++;
    return end * 128 + v;
  }
  const e = text.charCodeAt(j);
  if (e === 0x2b || e === 0x2f || e === 0x3d || e === 0x2d || e === 0x5f) {
    return (j + 1) * 128 + b64Value(e);
  }
  return -1;
}

/**
 * Every base64 symbol of `text` (`readBase64Symbol`), in parallel arrays: its value and the
 * characters it spans. `runs` holds `[from, to)` symbol indexes of each maximal run of adjacent
 * symbols. Linear. Pure.
 */
function base64Symbols(text: string): {
  v: Uint8Array;
  start: Int32Array;
  end: Int32Array;
  runs: number[];
} {
  const v = new Uint8Array(text.length);
  const start = new Int32Array(text.length);
  const end = new Int32Array(text.length);
  const runs: number[] = [];
  let count = 0;
  let runFrom = 0;
  let i = 0;
  while (i < text.length) {
    const packed = readBase64Symbol(text, i);
    if (packed >= 0) {
      const to = Math.floor(packed / 128);
      v[count] = packed % 128;
      start[count] = i;
      end[count] = to;
      count++;
      i = to;
      continue;
    }
    if (count > runFrom) runs.push(runFrom, count);
    runFrom = count;
    i++;
  }
  if (count > runFrom) runs.push(runFrom, count);
  return { v, start, end, runs };
}

/**
 * Source ranges of `text` that hold a pattern once decoded from base64: the symbols with any of
 * its bits, plus `BASE64_EDGE_SYMBOLS` on each side (within the run). Each stretch of a run
 * between `=` is decoded at its four symbol shifts and searched with KMP, so the work is linear
 * in the text for each pattern. When `cutAt` is the end of a run (a text cut at a length cap ends
 * there), a run ending with the first `CUT_MIN` or more bytes of a pattern is replaced from there
 * to the end. Pure.
 */
function base64Hits(
  text: string,
  patterns: readonly BytePattern[],
  cutAt: number,
): [number, number][] {
  const out: [number, number][] = [];
  const { v, start, end, runs } = base64Symbols(text);
  const minSymbols = Math.ceil((CUT_MIN * 8) / 6);
  const edge = BASE64_EDGE_SYMBOLS;
  const states = new Int32Array(patterns.length);
  for (let r = 0; r < runs.length; r += 2) {
    const runFrom = runs[r] ?? 0;
    const runTo = runs[r + 1] ?? 0;
    const range = (first: number, last: number): [number, number] => [
      start[Math.max(runFrom, first - edge)] ?? 0,
      end[Math.min(runTo - 1, last + edge)] ?? 0,
    ];
    let segFrom = runFrom;
    while (segFrom < runTo) {
      let segTo = segFrom;
      while (segTo < runTo && v[segTo] !== PAD) segTo++;
      const cutHere = segTo === runTo && end[runTo - 1] === cutAt;
      for (let shift = 0; shift < 4 && segTo - segFrom >= minSymbols; shift++) {
        const base = segFrom + shift;
        states.fill(0);
        let acc = 0;
        let bits = 0;
        let byteIndex = 0;
        for (let s = base; s < segTo; s++) {
          acc = ((acc << 6) | (v[s] ?? 0)) & 0xffff;
          bits += 6;
          if (bits < 8) continue;
          bits -= 8;
          const byte = (acc >> bits) & 0xff;
          for (let p = 0; p < patterns.length; p++) {
            const { bytes, fail } = patterns[p] as BytePattern;
            let k = states[p] ?? 0;
            while (k > 0 && bytes[k] !== byte) k = fail[k - 1] ?? 0;
            if (bytes[k] === byte) k++;
            if (k === bytes.length) {
              const first = byteIndex - bytes.length + 1;
              out.push(
                range(
                  base + Math.floor((first * 8) / 6),
                  base + Math.floor(((byteIndex + 1) * 8 - 1) / 6),
                ),
              );
              k = fail[k - 1] ?? 0;
            }
            states[p] = k;
          }
          byteIndex++;
        }
        if (!cutHere) continue;
        for (let p = 0; p < patterns.length; p++) {
          const k = states[p] ?? 0;
          if (k < CUT_MIN) continue;
          const first = base + Math.floor(((byteIndex - k) * 8) / 6);
          out.push([start[Math.max(runFrom, first - edge)] ?? 0, cutAt]);
        }
      }
      segFrom = segTo + 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Escapes, by decoding
// ---------------------------------------------------------------------------------------------

/**
 * The escape at `i`, decoded: `[text, end]`, or undefined. Numeric HTML entities `&#N;` and
 * `&#xH;` (also `&amp;#N;`, any case, any leading zeros), `\uXXXX`, `\u{X}`, `\xXX` and CSS hex
 * escapes such as `\48 ` (one backslash or two), and `%XX` (one character per byte). Pure.
 */
function readEscape(text: string, i: number): [string, number] | undefined {
  const c = text.charCodeAt(i);
  if (c === 0x26) {
    let j = i + 1;
    if (text.slice(j, j + 4).toLowerCase() === 'amp;') j += 4;
    if (text.charCodeAt(j) !== 0x23) return undefined;
    j++;
    let cp: number;
    if ((text.charCodeAt(j) | 0x20) === 0x78) {
      const h = readHex(text, j + 1, 1, 8);
      if (!h) return undefined;
      [cp, j] = h;
    } else {
      let k = j;
      cp = 0;
      while (
        k < text.length &&
        k - j < 10 &&
        text.charCodeAt(k) >= 0x30 &&
        text.charCodeAt(k) <= 0x39
      ) {
        cp = cp * 10 + (text.charCodeAt(k) - 0x30);
        k++;
      }
      if (k === j) return undefined;
      j = k;
    }
    if (text.charCodeAt(j) !== 0x3b) return undefined;
    if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
    return [String.fromCodePoint(cp), j + 1];
  }
  if (c === 0x25) {
    const h = readHex(text, i + 1, 2, 2);
    return h ? [String.fromCharCode(h[0]), h[1]] : undefined;
  }
  if (c !== 0x5c) return undefined;
  let j = i + 1;
  if (text.charCodeAt(j) === 0x5c) j++;
  const kind = text.charCodeAt(j) | 0x20;
  if (kind === 0x78) {
    const h = readHex(text, j + 1, 2, 2);
    return h ? [String.fromCharCode(h[0]), h[1]] : undefined;
  }
  if (kind !== 0x75) {
    // A CSS hex escape: 1 to 6 hex digits and one optional space (`\48 \75 ...`).
    const h = readHex(text, j, 1, 6);
    if (!h || h[0] <= 0 || h[0] > 0x10ffff || (h[0] >= 0xd800 && h[0] <= 0xdfff)) return undefined;
    const next = text.charCodeAt(h[1]);
    const end = next === 0x20 || next === 0x09 || next === 0x0a ? h[1] + 1 : h[1];
    return [String.fromCodePoint(h[0]), end];
  }
  if (text.charCodeAt(j + 1) === 0x7b) {
    const h = readHex(text, j + 2, 1, 8);
    if (!h || text.charCodeAt(h[1]) !== 0x7d || h[0] > 0x10ffff) return undefined;
    return [String.fromCodePoint(h[0]), h[1] + 1];
  }
  const h = readHex(text, j + 1, 4, 4);
  return h ? [String.fromCharCode(h[0]), h[1]] : undefined;
}

/**
 * `text` with its escapes decoded (`readEscape`) and literal characters kept, and for each code
 * unit of the result the span of `text` it came from; undefined when `text` has no escape.
 * Linear. Pure.
 */
function decodeEscapes(
  text: string,
): { decoded: string; starts: number[]; ends: number[] } | undefined {
  let decoded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let any = false;
  let i = 0;
  while (i < text.length) {
    const esc = readEscape(text, i);
    const chunk = esc ? esc[0] : text.charAt(i);
    const next = esc ? esc[1] : i + 1;
    if (esc) any = true;
    for (let k = 0; k < chunk.length; k++) {
      starts.push(i);
      ends.push(next);
    }
    decoded += chunk;
    i = next;
  }
  return any ? { decoded, starts, ends } : undefined;
}

/** Length of the longest start of `target`, `min` or more, that `hay` ends with; 0 if none. */
function cutPrefixLength(hay: string, target: string, min: number): number {
  for (let k = Math.min(target.length - 1, hay.length); k >= min; k--) {
    if (hay.endsWith(target.slice(0, k))) return k;
  }
  return 0;
}

/** Text that ends with an ellipsis: a snippet cut at a length cap. */
const ELLIPSES = ['…', '...'];

/**
 * `text` with every encoded copy of a value replaced by `[redacted]`, overlapping matches merged
 * into one: hex as it is; escapes and base64 found by decoding, replacing the source characters
 * of the match (plus `BASE64_EDGE_SYMBOLS` symbols each side for base64). A text cut at a length
 * cap (it ends with an ellipsis) whose end is the start of an encoded value, 4 bytes or characters
 * of it or more (8 hex digits), has that end replaced too. Linear in the text for each value; no
 * regex is built from a value. Pure.
 */
export function redactEncoded(text: string, prepared: EncodedRedaction): string {
  if (prepared.bytes.length === 0 || text.length < MIN_REDACT_LENGTH) return text;
  const ranges: [number, number][] = [];
  const ellipsis = ELLIPSES.find((e) => text.endsWith(e));
  const coreEnd = ellipsis ? text.length - ellipsis.length : -1;

  // Hex.
  const folded = foldCase(text);
  for (const needle of prepared.hex) {
    for (let i = folded.indexOf(needle); i >= 0; i = folded.indexOf(needle, i + 1)) {
      ranges.push([i, i + needle.length]);
    }
    if (ellipsis) {
      const k = cutPrefixLength(folded.slice(0, coreEnd), needle, MIN_ENCODED_NEEDLE_LENGTH);
      if (k > 0) ranges.push([coreEnd - k, coreEnd]);
    }
  }

  // Escapes.
  if (text.includes('&') || text.includes('\\') || text.includes('%')) {
    const esc = decodeEscapes(text);
    if (esc) {
      const hay = foldCase(esc.decoded);
      for (const target of prepared.texts) {
        for (let k = hay.indexOf(target); k >= 0; k = hay.indexOf(target, k + 1)) {
          ranges.push([esc.starts[k] ?? 0, esc.ends[k + target.length - 1] ?? text.length]);
        }
      }
      if (ellipsis) {
        const decodedCoreEnd = hay.length - ellipsis.length;
        const core = hay.slice(0, decodedCoreEnd);
        for (const target of prepared.texts) {
          const k = cutPrefixLength(core, target, CUT_MIN);
          if (k > 0) ranges.push([esc.starts[decodedCoreEnd - k] ?? 0, coreEnd]);
        }
      }
    }
  }

  // Base64.
  for (const range of base64Hits(text, prepared.bytes, coreEnd)) ranges.push(range);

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
 * `redaction` that also replaces encoded copies of its values: each string goes through the core
 * set's `redact`, then `redactEncoded`. What to search for is built once per set and the result is
 * cached, so calling this again with either set is cheap and returns the same set. Pure apart
 * from that cache.
 */
export function withEncodedForms(redaction: RedactionSet): RedactionSet {
  if (encodedSets.has(redaction)) return redaction;
  const known = encodedFor.get(redaction);
  if (known) return known;
  const prepared = prepareEncodedRedaction(redaction.fieldValues);
  let out: RedactionSet = redaction;
  if (prepared.bytes.length > 0) {
    const redact = (text: string) => redactEncoded(redaction.redact(text), prepared);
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
