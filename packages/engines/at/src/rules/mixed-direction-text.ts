import type { RuleMeta } from '@clear-a11y/core';
import {
  bidiClass,
  drawn,
  isRtlClass,
  resolveLevels,
  visualOrder,
  visualRuns,
} from '../lib/bidi.js';

export const mixedDirectionTextRule: RuleMeta = {
  id: 'at/mixed-direction-text',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: 'Right-to-left text shown in a different order than it is written',
  description:
    'Arabic or Hebrew text on a left-to-right page, with no dir attribute, <bdi> or direction marks, next to numbers, Latin words or punctuation. The browser lays the pieces out by the page direction, so a number, a word or a full stop can show on the wrong side of the right-to-left text: the order on screen differs from the order it is written and read aloud in (H34, H56). Found by running the Unicode bidirectional algorithm on the text both ways. A person decides whether the different order changes the meaning.',
  fix: 'Mark the right-to-left passage with its direction: dir="rtl" on the element that holds it (with its lang), <bdi> or dir="auto" for text you insert, or a right-to-left mark (&rlm;) after punctuation that ends it.',
};

/** Primary language subtags of languages written right to left by default. */
const RTL_LANGUAGES = new Set([
  'ar',
  'arc',
  'azb',
  'bal',
  'bqi',
  'ckb',
  'dv',
  'fa',
  'glk',
  'he',
  'iw',
  'ji',
  'khw',
  'lrc',
  'mzn',
  'nqo',
  'pnb',
  'prs',
  'ps',
  'sd',
  'syr',
  'ug',
  'ur',
  'yi',
]);
/** Script subtags written right to left. */
const RTL_SCRIPTS = new Set([
  'arab',
  'hebr',
  'syrc',
  'thaa',
  'nkoo',
  'adlm',
  'rohg',
  'samr',
  'mand',
]);

/** True when a language tag (`he`, `ar-EG`, `ku-Arab`) names a right-to-left language or script. */
export function isRtlLanguage(lang: string | undefined): boolean {
  if (!lang) return false;
  const parts = lang.trim().toLowerCase().split(/[-_]/);
  const script = parts.find((p, i) => i > 0 && p.length === 4);
  if (script) return RTL_SCRIPTS.has(script);
  return RTL_LANGUAGES.has(parts[0] ?? '');
}

/** An inline element inside the paragraph, by its place in the paragraph's text. */
export interface BidiSpan {
  selector: string;
  /** UTF-16 offsets into `BidiParagraph.text`, end exclusive. */
  start: number;
  end: number;
  /** Its own `lang` attribute, if any. */
  lang?: string;
  /**
   * Laid out on its own: a `dir` attribute, `<bdi>`, an isolating or embedding `unicode-bidi`, or
   * code. Its text acts as one neutral piece for the text around it, and nothing inside is judged.
   */
  resolved: boolean;
}

/** The text of one block, as the browser lays it out in one or more paragraphs. */
export interface BidiParagraph {
  selector: string;
  /** Whitespace collapsed; `\n` where a `<br>` breaks the line into a new paragraph. */
  text: string;
  /** The block's computed `direction`. */
  direction: 'ltr' | 'rtl';
  /** The block's language (its nearest `lang`). */
  lang?: string;
  spans: BidiSpan[];
}

export interface DirectionBreak {
  selector: string;
  /** What marks out the passage: the whole block, an inline element, or quotation marks. */
  kind: 'paragraph' | 'element' | 'quote';
  /** The passage in written order: what a screen reader reads. */
  text: string;
  /** Pieces as the page shows them, read from right to left. */
  shownRightToLeft: string[];
  /** Pieces as they would show with a right-to-left direction, read from right to left. */
  writtenRightToLeft: string[];
  /** What the page direction moves: Latin words, numbers, or only punctuation. */
  moves: 'latin' | 'number' | 'punctuation';
  lang?: string;
}

/** Quotation marks that open a quoted passage, and the marks that may close it. */
const QUOTES: Readonly<Record<string, string>> = {
  '"': '"',
  '\u201c': '\u201d', // “ ”
  '\u201e': '\u201c\u201d', // „ “ or „ ”
  '\u00ab': '\u00bb', // « »
  '\u00bb': '\u00ab', // » « (Danish, Hebrew)
  '\u2039': '\u203a', // ‹ ›
  '\u300c': '\u300d', // 「 」
};

/** Fewest right-to-left letters a passage needs before it is judged. */
const MIN_RTL_LETTERS = 2;
/** Longest paragraph judged, in characters, so a long article stays fast. */
const MAX_CHARS = 4000;
/** Most passages reported for one block. */
const MAX_PER_BLOCK = 3;

const BIDI_CONTROL = (k: string) => k === 'X';

interface Candidate {
  start: number;
  end: number;
  kind: DirectionBreak['kind'];
  selector: string;
  lang?: string;
}

/** Quoted stretches inside [from, to) of the code points, inner text only. */
function quotedRanges(chars: readonly string[], from: number, to: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  // An opening mark with no closing mark after it has none after any later one either.
  const unclosed = new Set<string>();
  for (let i = from; i < to; i++) {
    const closers = QUOTES[chars[i]!];
    if (!closers || unclosed.has(chars[i]!)) continue;
    let j = i + 1;
    while (j < to && !closers.includes(chars[j]!)) j++;
    if (j >= to) {
      unclosed.add(chars[i]!);
      continue;
    }
    if (j > i + 1) out.push([i + 1, j]);
    i = j;
  }
  return out;
}

/**
 * Pure: passages of right-to-left text in a left-to-right block that the page shows in a different
 * order than they are written. A passage is the whole block when its text starts with right-to-left
 * letters, an inline element, or text in quotation marks. It counts as right-to-left when its own
 * `lang` (or the block's) says so, or its first strong letter is right to left (as `dir="auto"`
 * and `<bdi>` decide); it needs at least as many right-to-left letters as Latin ones. The page
 * shows it by the block's direction; written right to left it would show by its own. When the two
 * layouts differ, a reader who reads it right to left meets the pieces in another order than a
 * screen reader reads them.
 */
export function findMixedDirectionBreaks(p: BidiParagraph): DirectionBreak[] {
  if (p.direction !== 'ltr' || !p.text) return [];
  const text = p.text.length > MAX_CHARS ? p.text.slice(0, MAX_CHARS) : p.text;
  // Code points, and the code point index of each UTF-16 offset.
  const chars = Array.from(text);
  const at: number[] = [];
  for (let i = 0; i < chars.length; i++) for (let u = 0; u < chars[i]!.length; u++) at.push(i);
  at.push(chars.length);
  const cp = (offset: number) => at[Math.min(Math.max(offset, 0), at.length - 1)]!;
  const classes = chars.map((c) => bidiClass(c.codePointAt(0) ?? 0));
  // Explicit embedding and isolate controls: the author chose the order; leave the block alone.
  if (classes.some(BIDI_CONTROL)) return [];
  if (!classes.some(isRtlClass)) return [];

  const resolved = p.spans.filter((s) => s.resolved).map((s) => [cp(s.start), cp(s.end)] as const);
  // A passage laid out on its own is one neutral piece for the text around it.
  const laidOut = chars.map((c, i) => (resolved.some(([a, b]) => i >= a && i < b) ? '\ufffc' : c));
  const inResolved = (a: number, b: number) => resolved.some(([s, e]) => a < e && b > s && a >= s);

  const out: DirectionBreak[] = [];
  let start = 0;
  for (let i = 0; i <= chars.length; i++) {
    if (i < chars.length && classes[i] !== 'B') continue;
    out.push(...paragraphBreaks(p, laidOut, start, i, cp, inResolved));
    start = i + 1;
  }
  return out.slice(0, MAX_PER_BLOCK);
}

function paragraphBreaks(
  p: BidiParagraph,
  chars: readonly string[],
  from: number,
  to: number,
  cp: (offset: number) => number,
  inResolved: (a: number, b: number) => boolean,
): DirectionBreak[] {
  if (to <= from) return [];
  const para = chars.slice(from, to);
  if (!para.some((c) => isRtlClass(bidiClass(c.codePointAt(0) ?? 0)))) return [];
  const shownLevels = resolveLevels(para, 0);

  const candidates: Candidate[] = [
    { start: from, end: to, kind: 'paragraph', selector: p.selector, ...lang(p.lang) },
  ];
  for (const s of p.spans) {
    if (s.resolved) continue;
    const a = cp(s.start);
    const b = cp(s.end);
    if (a >= from && b <= to && b > a)
      candidates.push({
        start: a,
        end: b,
        kind: 'element',
        selector: s.selector,
        ...lang(s.lang ?? innermostLang(p, a, b, cp)),
      });
  }
  for (const [a, b] of quotedRanges(chars, from, to)) {
    const span = innermostSpan(p, a, b, cp);
    candidates.push({
      start: a,
      end: b,
      kind: 'quote',
      selector: span?.selector ?? p.selector,
      ...lang(innermostLang(p, a, b, cp)),
    });
  }

  const found: Array<DirectionBreak & { start: number; end: number }> = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    let a = c.start;
    let b = c.end;
    while (a < b && bidiClass(chars[a]!.codePointAt(0) ?? 0) === 'WS') a++;
    while (b > a && bidiClass(chars[b - 1]!.codePointAt(0) ?? 0) === 'WS') b--;
    const key = `${a}:${b}`;
    if (b <= a || seen.has(key) || inResolved(a, b)) continue;
    seen.add(key);
    const passage = chars.slice(a, b);
    const types = passage.map((ch) => bidiClass(ch.codePointAt(0) ?? 0));
    const rtl = types.filter(isRtlClass).length;
    const ltr = types.filter((k) => k === 'L').length;
    if (rtl < MIN_RTL_LETTERS || rtl < ltr) continue;
    const first = types.find((k) => k === 'L' || isRtlClass(k));
    const rtlFirst = first !== undefined && isRtlClass(first);
    // Right to left by its language or its first letter: a Hebrew word inside an English sentence
    // (or element) is part of the English sentence.
    if (!rtlFirst && !isRtlLanguage(c.lang)) continue;
    const shown = shownLevels.slice(a - from, b - from);
    const written = resolveLevels(passage, 1);
    if (drawn(passage, shown) === drawn(passage, written)) continue;
    found.push({
      start: a,
      end: b,
      selector: c.selector,
      kind: c.kind,
      text: passage.join(''),
      shownRightToLeft: visualRuns(passage, visualOrder(shown)).reverse(),
      writtenRightToLeft: visualRuns(passage, visualOrder(written)).reverse(),
      moves: types.includes('L')
        ? 'latin'
        : types.some((k) => k === 'EN' || k === 'AN')
          ? 'number'
          : 'punctuation',
      ...lang(c.lang),
    });
  }
  // The smallest passage says where the problem is: drop one that holds another.
  return found
    .filter(
      (f) =>
        !found.some(
          (g) =>
            g !== f && g.start >= f.start && g.end <= f.end && (g.start > f.start || g.end < f.end),
        ),
    )
    .map(({ start: _s, end: _e, ...rest }) => rest);
}

const lang = (l: string | undefined) => (l ? { lang: l } : {});

/** The deepest unresolved span holding [a, b), by code point range. */
function innermostSpan(
  p: BidiParagraph,
  a: number,
  b: number,
  cp: (offset: number) => number,
): BidiSpan | undefined {
  let best: BidiSpan | undefined;
  for (const s of p.spans) {
    if (s.resolved || cp(s.start) > a || cp(s.end) < b) continue;
    if (!best || s.end - s.start <= best.end - best.start) best = s;
  }
  return best;
}

/** The `lang` of the deepest span with one that holds [a, b), or the block's. */
function innermostLang(
  p: BidiParagraph,
  a: number,
  b: number,
  cp: (offset: number) => number,
): string | undefined {
  let best: BidiSpan | undefined;
  for (const s of p.spans) {
    if (!s.lang || cp(s.start) > a || cp(s.end) < b) continue;
    if (!best || s.end - s.start <= best.end - best.start) best = s;
  }
  return best?.lang ?? p.lang;
}
