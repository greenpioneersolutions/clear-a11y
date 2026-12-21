/**
 * A pure subset of the Unicode Bidirectional Algorithm (UAX #9), for `at/mixed-direction-text`
 * (1.3.2, H34 and H56): how a browser lays out a run of mixed left-to-right and right-to-left text.
 * It covers what a paragraph without explicit embedding or isolate controls needs: character
 * types for the scripts and punctuation that matter (Hebrew, Arabic, Syriac, Thaana, NKo, digits,
 * separators, brackets), the weak and neutral rules (W1 to W7, N0 to N2), levels (I1, I2), trailing
 * whitespace (L1), reordering (L2) and mirrored glyphs (L4). Text with explicit controls (LRE, RLE,
 * LRO, RLO, PDF, LRI, RLI, FSI, PDI) is the author choosing an order, so callers skip it. No
 * regular expressions: every step is a linear pass, so no input can make it slow.
 */

export type BidiClass =
  | 'L'
  | 'R'
  | 'AL'
  | 'EN'
  | 'ES'
  | 'ET'
  | 'AN'
  | 'CS'
  | 'NSM'
  | 'BN'
  | 'B'
  | 'S'
  | 'WS'
  | 'ON'
  /** An explicit embedding, override or isolate control (U+202A–U+202E, U+2066–U+2069). */
  | 'X';

/** Bidi classes of the ASCII characters, by code point. */
const ASCII: readonly BidiClass[] = (() => {
  const t: BidiClass[] = [];
  for (let c = 0; c < 128; c++) {
    let k: BidiClass = 'ON';
    if (c <= 8 || (c >= 0x0e && c <= 0x1b) || c === 0x7f) k = 'BN';
    else if (c === 0x09 || c === 0x0b || c === 0x1f) k = 'S';
    else if (c === 0x0a || c === 0x0d || (c >= 0x1c && c <= 0x1e)) k = 'B';
    else if (c === 0x0c || c === 0x20) k = 'WS';
    else if (c >= 0x23 && c <= 0x25)
      k = 'ET'; // # $ %
    else if (c === 0x2b || c === 0x2d)
      k = 'ES'; // + -
    else if (c === 0x2c || c === 0x2e || c === 0x2f || c === 0x3a)
      k = 'CS'; // , . / :
    else if (c >= 0x30 && c <= 0x39) k = 'EN';
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) k = 'L';
    t.push(k);
  }
  return t;
})();

const inRange = (c: number, ranges: ReadonlyArray<readonly [number, number]>) =>
  ranges.some(([a, b]) => c >= a && c <= b);

const HEBREW_MARKS: ReadonlyArray<readonly [number, number]> = [
  [0x0591, 0x05bd],
  [0x05bf, 0x05bf],
  [0x05c1, 0x05c2],
  [0x05c4, 0x05c5],
  [0x05c7, 0x05c7],
];

const ARABIC_MARKS: ReadonlyArray<readonly [number, number]> = [
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
  [0x06d6, 0x06dc],
  [0x06df, 0x06e4],
  [0x06e7, 0x06e8],
  [0x06ea, 0x06ed],
];

function arabicClass(c: number): BidiClass {
  if (c <= 0x0605) return 'AN';
  if (c <= 0x0607) return 'ON';
  if (c === 0x0609 || c === 0x060a || c === 0x066a) return 'ET';
  if (c === 0x060c) return 'CS';
  if (c === 0x060e || c === 0x060f || c === 0x06de || c === 0x06e9) return 'ON';
  if (inRange(c, ARABIC_MARKS)) return 'NSM';
  if ((c >= 0x0660 && c <= 0x0669) || c === 0x066b || c === 0x066c || c === 0x06dd) return 'AN';
  if (c >= 0x06f0 && c <= 0x06f9) return 'EN';
  return 'AL';
}

function latin1Class(c: number): BidiClass {
  if (c === 0x85) return 'B';
  if (c < 0xa0) return 'BN';
  if (c === 0xa0) return 'CS';
  if ((c >= 0xa2 && c <= 0xa5) || c === 0xb0 || c === 0xb1) return 'ET';
  if (c === 0xad) return 'BN';
  if (c === 0xb2 || c === 0xb3 || c === 0xb9) return 'EN';
  if (c === 0xaa || c === 0xb5 || c === 0xba) return 'L';
  if (c <= 0xbf || c === 0xd7 || c === 0xf7) return 'ON';
  return 'L';
}

function punctuationClass(c: number): BidiClass {
  if (c <= 0x200a || c === 0x2028 || c === 0x205f) return 'WS';
  if (c <= 0x200d || (c >= 0x2060 && c <= 0x2064) || (c >= 0x206a && c <= 0x206f)) return 'BN';
  if (c === 0x200e) return 'L'; // LEFT-TO-RIGHT MARK
  if (c === 0x200f) return 'R'; // RIGHT-TO-LEFT MARK
  if (c === 0x2029) return 'B';
  if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return 'X';
  if (c === 0x202f || c === 0x2044) return 'CS';
  if (c >= 0x2030 && c <= 0x2034) return 'ET';
  if (c === 0x2070 || (c >= 0x2074 && c <= 0x2079) || (c >= 0x2080 && c <= 0x2089)) return 'EN';
  if (c === 0x207a || c === 0x207b || c === 0x208a || c === 0x208b) return 'ES';
  if (c === 0x2071 || c === 0x207f || (c >= 0x2090 && c <= 0x209f)) return 'L';
  if (c >= 0x20a0 && c <= 0x20cf) return 'ET';
  if (c >= 0x20d0 && c <= 0x20ff) return 'NSM';
  return 'ON';
}

/** The bidi class of one code point (UAX #9 table 4), for the characters the checks meet. */
export function bidiClass(c: number): BidiClass {
  if (c < 0x80) return ASCII[c]!;
  if (c <= 0xff) return latin1Class(c);
  if (c >= 0x0300 && c <= 0x036f) return 'NSM';
  if (c >= 0x0483 && c <= 0x0489) return 'NSM';
  if (c >= 0x0590 && c <= 0x05ff) return inRange(c, HEBREW_MARKS) ? 'NSM' : 'R';
  if (c >= 0x0600 && c <= 0x06ff) return arabicClass(c);
  if (c >= 0x0700 && c <= 0x074f)
    return c === 0x0711 || (c >= 0x0730 && c <= 0x074a) ? 'NSM' : 'AL';
  if (c >= 0x0750 && c <= 0x077f) return 'AL';
  if (c >= 0x0780 && c <= 0x07bf) return c >= 0x07a6 && c <= 0x07b0 ? 'NSM' : 'AL';
  if (c >= 0x07c0 && c <= 0x07ff) {
    if ((c >= 0x07eb && c <= 0x07f3) || c === 0x07fd) return 'NSM';
    return c >= 0x07f6 && c <= 0x07f9 ? 'ON' : 'R';
  }
  if (c >= 0x0800 && c <= 0x085f) return 'R';
  if (c >= 0x0860 && c <= 0x08c9) return 'AL';
  if (c >= 0x08ca && c <= 0x08ff) return c === 0x08e2 ? 'AN' : 'NSM';
  if (c >= 0x2000 && c <= 0x20ff) return punctuationClass(c);
  if (c === 0x2212) return 'ES';
  if (c === 0x2213) return 'ET';
  if (c >= 0x2100 && c <= 0x2bff) return 'ON';
  if (c >= 0x2e00 && c <= 0x2e7f) return 'ON';
  if (c === 0x3000) return 'WS';
  if ((c >= 0x3001 && c <= 0x3004) || (c >= 0x3008 && c <= 0x3020) || c === 0x3030) return 'ON';
  if (c >= 0xfb1d && c <= 0xfb4f) return c === 0xfb1e ? 'NSM' : c === 0xfb29 ? 'ES' : 'R';
  if (c >= 0xfb50 && c <= 0xfdff) return c === 0xfd3e || c === 0xfd3f ? 'ON' : 'AL';
  if ((c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xfe20 && c <= 0xfe2f)) return 'NSM';
  if (c >= 0xfe50 && c <= 0xfe6f) {
    if (c === 0xfe50 || c === 0xfe52 || c === 0xfe55) return 'CS';
    if (c === 0xfe5f || c === 0xfe69 || c === 0xfe6a) return 'ET';
    return c === 0xfe62 || c === 0xfe63 ? 'ES' : 'ON';
  }
  if (c >= 0xfe70 && c <= 0xfefe) return 'AL';
  if (c === 0xfeff) return 'BN';
  if (c >= 0xff01 && c <= 0xff20) {
    if (c >= 0xff03 && c <= 0xff05) return 'ET';
    if (c === 0xff0b || c === 0xff0d) return 'ES';
    if (c === 0xff0c || c === 0xff0e || c === 0xff0f || c === 0xff1a) return 'CS';
    return c >= 0xff10 && c <= 0xff19 ? 'EN' : 'ON';
  }
  if ((c >= 0xff3b && c <= 0xff40) || (c >= 0xff5b && c <= 0xff65)) return 'ON';
  if (c >= 0xffe0 && c <= 0xffe6) return 'ET';
  if (c >= 0xfff9 && c <= 0xfffd) return 'ON';
  if (c >= 0x10800 && c <= 0x10fff) return 'R';
  if (c >= 0x1e800 && c <= 0x1edff) return 'R';
  if (c >= 0x1ee00 && c <= 0x1eeff) return 'AL';
  if (c >= 0x1f000 && c <= 0x1faff) return 'ON';
  if (c >= 0xe0001 && c <= 0xe007f) return 'BN';
  if (c >= 0xe0100 && c <= 0xe01ef) return 'NSM';
  return 'L';
}

/** Strongly right-to-left: Hebrew (R) or Arabic letters (AL), and the right-to-left mark. */
export const isRtlClass = (k: BidiClass) => k === 'R' || k === 'AL';

/** Characters drawn as their mirror image at an odd (right-to-left) level (L4). */
const MIRROR: Readonly<Record<string, string>> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
  '«': '»',
  '»': '«',
  '‹': '›',
  '›': '‹',
  '≤': '≥',
  '≥': '≤',
};

/** Paired brackets (BidiBrackets.txt), opening to closing. */
const BRACKETS: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };
const CLOSING = new Set(Object.values(BRACKETS));
/** UAX #9 BD16: the bracket stack holds at most 63 openings. */
const MAX_BRACKET_DEPTH = 63;

/** Strong direction of a resolved type for the neutral rules: numbers count as right-to-left. */
const strongOf = (k: BidiClass): 'L' | 'R' | undefined =>
  k === 'L' ? 'L' : k === 'R' || k === 'EN' || k === 'AN' ? 'R' : undefined;

const isNeutral = (k: BidiClass) => k === 'B' || k === 'S' || k === 'WS' || k === 'ON';

/**
 * Embedding levels of each character of one paragraph (code points, no paragraph separators inside
 * and no explicit controls), with paragraph level `base` (0 left to right, 1 right to left).
 */
export function resolveLevels(chars: readonly string[], base: 0 | 1): number[] {
  const all = chars.map((ch) => bidiClass(ch.codePointAt(0) ?? 0));
  // X9: boundary neutrals (BN) take no part; they get a neighbour's level at the end.
  const idx: number[] = [];
  for (let i = 0; i < all.length; i++) if (all[i] !== 'BN') idx.push(i);
  const t = idx.map((i) => all[i]!);
  const ch = idx.map((i) => chars[i]!);
  const m = t.length;
  const e: 'L' | 'R' = base ? 'R' : 'L';
  const sos = e;
  const eos = e;

  // W1: a mark takes the type of what it sits on.
  for (let k = 0; k < m; k++) if (t[k] === 'NSM') t[k] = k === 0 ? sos : t[k - 1]!;
  // W2: European digits after Arabic letters are Arabic digits.
  let strong: BidiClass = sos;
  for (let k = 0; k < m; k++) {
    if (t[k] === 'L' || t[k] === 'R' || t[k] === 'AL') strong = t[k]!;
    else if (t[k] === 'EN' && strong === 'AL') t[k] = 'AN';
  }
  // W3
  for (let k = 0; k < m; k++) if (t[k] === 'AL') t[k] = 'R';
  // W4: one separator between two numbers of the same kind joins them.
  for (let k = 1; k < m - 1; k++) {
    const a = t[k - 1];
    const b = t[k + 1];
    if (t[k] === 'ES' && a === 'EN' && b === 'EN') t[k] = 'EN';
    else if (t[k] === 'CS' && a === b && (a === 'EN' || a === 'AN')) t[k] = a;
  }
  // W5: terminators next to European digits ("$", "%") are part of the number.
  for (let k = 0; k < m;) {
    if (t[k] !== 'ET') {
      k++;
      continue;
    }
    let j = k;
    while (j < m && t[j] === 'ET') j++;
    if ((k > 0 && t[k - 1] === 'EN') || (j < m && t[j] === 'EN'))
      for (let x = k; x < j; x++) t[x] = 'EN';
    k = j;
  }
  // W6
  for (let k = 0; k < m; k++) if (t[k] === 'ES' || t[k] === 'ET' || t[k] === 'CS') t[k] = 'ON';
  // W7: European digits after left-to-right text are left to right.
  strong = sos;
  for (let k = 0; k < m; k++) {
    if (t[k] === 'L' || t[k] === 'R') strong = t[k]!;
    else if (t[k] === 'EN' && strong === 'L') t[k] = 'L';
  }

  // N0: paired brackets take the direction of what they enclose, or of what precedes them.
  const pairs: Array<[number, number]> = [];
  const stack: Array<{ close: string; at: number }> = [];
  for (let k = 0; k < m; k++) {
    if (t[k] !== 'ON') continue;
    const c = ch[k]!;
    const close = BRACKETS[c];
    if (close) {
      if (stack.length >= MAX_BRACKET_DEPTH) break;
      stack.push({ close, at: k });
    } else if (CLOSING.has(c)) {
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s]!.close !== c) continue;
        pairs.push([stack[s]!.at, k]);
        stack.length = s;
        break;
      }
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [open, close] of pairs) {
    let same = false;
    let opposite = false;
    for (let k = open + 1; k < close; k++) {
      const s = strongOf(t[k]!);
      if (s === e) same = true;
      else if (s) opposite = true;
    }
    let dir: 'L' | 'R' | undefined;
    if (same) dir = e;
    else if (opposite) {
      let before: 'L' | 'R' = sos;
      for (let k = open - 1; k >= 0; k--) {
        const s = strongOf(t[k]!);
        if (s) {
          before = s;
          break;
        }
      }
      dir = before !== e ? before : e;
    }
    if (dir) {
      t[open] = dir;
      t[close] = dir;
    }
  }

  // N1, N2: neutrals between two of the same direction take it; others the paragraph's.
  for (let k = 0; k < m;) {
    if (!isNeutral(t[k]!)) {
      k++;
      continue;
    }
    let j = k;
    while (j < m && isNeutral(t[j]!)) j++;
    const before = k === 0 ? sos : (strongOf(t[k - 1]!) ?? e);
    const after = j === m ? eos : (strongOf(t[j]!) ?? e);
    const dir = before === after ? before : e;
    for (let x = k; x < j; x++) t[x] = dir;
    k = j;
  }

  // I1, I2
  const levels = new Array<number>(chars.length).fill(base);
  for (let k = 0; k < m; k++) {
    const type = t[k];
    let level: number = base;
    if (base === 0) level = type === 'R' ? 1 : type === 'AN' || type === 'EN' ? 2 : 0;
    else level = type === 'R' ? 1 : 2;
    levels[idx[k]!] = level;
  }
  // BN characters take the level of the character before them.
  for (let i = 0; i < all.length; i++)
    if (all[i] === 'BN') levels[i] = i === 0 ? base : levels[i - 1]!;
  // L1: segment separators, and whitespace before them or at the end of the line, go back to the
  // paragraph level.
  let trailing = true;
  for (let i = all.length - 1; i >= 0; i--) {
    const k = all[i]!;
    if (k === 'S' || k === 'B') {
      levels[i] = base;
      trailing = true;
    } else if (trailing && (k === 'WS' || k === 'BN')) levels[i] = base;
    else trailing = false;
  }
  return levels;
}

/** L2: the logical indices of the characters in the order they are drawn, left to right. */
export function visualOrder(levels: readonly number[]): number[] {
  const order = levels.map((_, i) => i);
  if (!levels.length) return order;
  let max = 0;
  let min = Infinity;
  for (const l of levels) {
    max = Math.max(max, l);
    min = Math.min(min, l);
  }
  const lowestOdd = min % 2 ? min : min + 1;
  for (let level = max; level >= lowestOdd; level--) {
    for (let i = 0; i < order.length;) {
      if (levels[order[i]!]! < level) {
        i++;
        continue;
      }
      let j = i;
      while (j < order.length && levels[order[j]!]! >= level) j++;
      for (let a = i, b = j - 1; a < b; a++, b--) {
        const x = order[a]!;
        order[a] = order[b]!;
        order[b] = x;
      }
      i = j;
    }
  }
  return order;
}

/** The glyphs as drawn left to right, mirrored at odd levels (L4). */
export function drawn(chars: readonly string[], levels: readonly number[]): string {
  return visualOrder(levels)
    .map((i) => (levels[i]! % 2 ? (MIRROR[chars[i]!] ?? chars[i]!) : chars[i]!))
    .join('');
}

/**
 * Pieces of text as they sit on screen, left to right: each piece is a stretch the eye reads in one
 * go (consecutive characters drawn in either direction), given in its written order.
 */
export function visualRuns(chars: readonly string[], order: readonly number[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < order.length;) {
    let j = i + 1;
    const step = order[i + 1] !== undefined ? order[i + 1]! - order[i]! : 0;
    if (step === 1 || step === -1)
      while (j < order.length && order[j]! - order[j - 1]! === step) j++;
    const first = Math.min(order[i]!, order[j - 1]!);
    const last = Math.max(order[i]!, order[j - 1]!);
    const text = chars
      .slice(first, last + 1)
      .join('')
      .trim();
    if (text) out.push(text);
    i = j;
  }
  return out;
}
