import type { RuleMeta } from '@clear-a11y/core';

export const spacedLettersRule: RuleMeta = {
  id: 'at/spaced-letters',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'likely',
  title: 'Letters spaced out with spaces inside a word',
  description:
    'A word is typed with a space (or a no-break space) between each of its letters to spread it out (F32). Screen readers read each letter on its own, so the word is lost, and search and translation tools miss it too.',
  fix: 'Write the word normally and spread its letters with the CSS letter-spacing property (C8), for example letter-spacing: 0.5em.',
};

/** Space characters people use to spread letters out: spaces, no-break and thin spaces, tabs. */
const SPACES = new Set([
  ' ',
  '\t',
  '\u00a0',
  '\u2002',
  '\u2003',
  '\u2004',
  '\u2005',
  '\u2006',
  '\u2007',
  '\u2008',
  '\u2009',
  '\u200a',
  '\u202f',
]);
/** Punctuation that may open or close a spaced word: `"S A L E!"`, `(N E W)`. */
const LEAD = new Set(['"', "'", '(', '[', '“', '‘', '«', '¡', '¿']);
const TRAIL = new Set(['"', "'", ')', ']', '”', '’', '»', '!', '?', ',', ';', ':']);

/** A spaced word needs at least this many letters: "N E W" is too short to tell from initials. */
export const MIN_SPACED_LETTERS = 4;
/** More than this many spaces between two letters is a gap, not spacing inside a word. */
const MAX_GAP = 3;
/** Only the start of a long text is read, so any input stays fast. */
const MAX_CHARS = 4000;

/** A letter that has upper and lower case (Latin, Greek, Cyrillic and others). */
const isCased = (c: string) => c.toLowerCase() !== c.toUpperCase();

export interface SpacedWord {
  /** The letters as written, one space apart: "S A L E". */
  text: string;
  /** The word they spell: "SALE". */
  word: string;
}

interface Token {
  chars: string[];
  /** Spaces after the token, up to the next token. */
  gap: number;
  /** A line break in the gap after the token. */
  newline: boolean;
}

function tokens(text: string): Token[] {
  const chars = Array.from(text.slice(0, MAX_CHARS));
  const out: Token[] = [];
  let i = 0;
  while (i < chars.length) {
    let j = i;
    while (j < chars.length && !SPACES.has(chars[j]!) && chars[j] !== '\n') j++;
    let k = j;
    let newline = false;
    while (k < chars.length && (SPACES.has(chars[k]!) || chars[k] === '\n')) {
      if (chars[k] === '\n') newline = true;
      k++;
    }
    if (j > i) out.push({ chars: chars.slice(i, j), gap: k - j, newline });
    else if (out.length) out[out.length - 1]!.newline ||= newline;
    i = k;
  }
  return out;
}

/** The single letter a token is, with the punctuation around it; null for anything else. */
function letterOf(chars: string[]): { letter: string; lead: boolean; trail: boolean } | null {
  let a = 0;
  let b = chars.length;
  while (a < b && a < 2 && LEAD.has(chars[a]!)) a++;
  while (b > a && chars.length - b < 2 && TRAIL.has(chars[b - 1]!)) b--;
  if (b - a !== 1) return null;
  const lead = a > 0;
  const trail = b < chars.length;
  const c = chars[a]!;
  return isCased(c) ? { letter: c, lead, trail } : null;
}

/**
 * Letters that are a list, not a word: in alphabetical order (an A to Z index, "A B C D" answer
 * options, grades), all the same ("X X X X"), or in a mix of cases no word is written in.
 */
function isWord(letters: readonly string[]): boolean {
  const lower = letters.map((l) => l.toLowerCase());
  const upper = letters.map((l) => l.toUpperCase());
  const allUpper = letters.every((l, i) => l === upper[i]);
  const allLower = letters.every((l, i) => l === lower[i]);
  const capitalized =
    letters[0] === upper[0] && letters.slice(1).every((l, i) => l === lower[i + 1]);
  if (!allUpper && !allLower && !capitalized) return false;
  if (lower.every((l) => l === lower[0])) return false;
  const ascending = lower.every(
    (l, i) => i === 0 || l.codePointAt(0)! > lower[i - 1]!.codePointAt(0)!,
  );
  return !ascending;
}

/**
 * Pure analysis for at/spaced-letters (F32). Returns the first run of `MIN_SPACED_LETTERS` or
 * more single letters separated by one to three spaces (any space character, no-break spaces
 * included) on one line, or null. Letters followed by a period are initials ("J. R. R."), so
 * they never form a run; letters in alphabetical order, all the same, or in mixed case are a list
 * or a code, not a word. Parsed by hand over the first 4000 characters, so it stays fast on any
 * input.
 */
export function detectSpacedWord(text: string): SpacedWord | null {
  const list = tokens(text);
  let run: string[] = [];
  let found: SpacedWord | null = null;
  const close = () => {
    if (!found && run.length >= MIN_SPACED_LETTERS && isWord(run))
      found = { text: run.join(' '), word: run.join('') };
    run = [];
  };
  for (let n = 0; n < list.length && !found; n++) {
    const t = list[n]!;
    const l = letterOf(t.chars);
    if (!l) {
      close();
      continue;
    }
    if (l.lead) close();
    run.push(l.letter);
    if (l.trail || t.gap > MAX_GAP || t.newline) close();
  }
  close();
  return found;
}
