/**
 * Pure reading of numbered and ordinal text ("1.", "Step 2", "Third"), for the 1.3.2 checks that
 * decide whether an order is clearly wrong: the reading order of reordered items
 * (`at/reading-order`) and the linear reading of layout tables (`at/layout-table-reading-order`).
 * Parsed by hand from the first words only, so no input length or shape can make it slow.
 */

const ORDINAL_WORDS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** Words that say "this comes last" without a number. */
const LAST_WORDS = new Set(['finally', 'lastly', 'last']);

/** Words a numbered step starts with: "Step 2", "Stage three", "Part 4:". */
const STEP_WORDS = new Set(['step', 'stage', 'phase', 'part']);

/** Punctuation that may follow a number or word that numbers an item: "3.", "3)", "3:", "Then,". */
const AFTER = new Set(['.', ')', ':', ',', '-', '–', '—']);

const isDigit = (c: string) => c >= '0' && c <= '9';

/** "3", "12" (one to three digits), or undefined. */
function digits(token: string): number | undefined {
  if (!token.length || token.length > 3) return undefined;
  for (const c of token) if (!isDigit(c)) return undefined;
  return Number(token);
}

/** A token without one trailing punctuation mark, and whether it had one. */
function strip(token: string): { word: string; punct: boolean } {
  const last = token.slice(-1);
  return AFTER.has(last)
    ? { word: token.slice(0, -1), punct: true }
    : { word: token, punct: false };
}

/** "1st", "2nd", "3rd", "4th", "11th": the number, or undefined. */
function suffixed(word: string): number | undefined {
  const suffix = word.slice(-2);
  if (!['st', 'nd', 'rd', 'th'].includes(suffix)) return undefined;
  return digits(word.slice(0, -2));
}

/**
 * The place an item says it has in a sequence, from its first words: `1.`, `2)`, `3:` (a number
 * followed by punctuation, or alone), `Step 2`, `Stage three`, `1st`, `First`, `Second`; `Finally` and
 * `Lastly` say "last" (Infinity). Undefined when the item isn't numbered: "2024 results",
 * "1.5 litres", "Then" and "Next" give no place of their own.
 */
export function ordinalOf(text: string): number | undefined {
  // Only the first words matter; a bounded slice keeps the work small on any input.
  const words = text.slice(0, 60).trim().toLowerCase().split(/\s+/);
  const first = words[0];
  if (!first) return undefined;
  const { word, punct } = strip(first);
  if (STEP_WORDS.has(word) && words[1]) {
    const next = strip(words[1]).word;
    return digits(next) ?? NUMBER_WORDS[next] ?? ORDINAL_WORDS[next];
  }
  // A bare number counts when it is all the item says (a step badge read on its own).
  if ((punct || words.length === 1) && digits(word) !== undefined) return digits(word);
  if (word.startsWith('#') && digits(word.slice(1)) !== undefined) return digits(word.slice(1));
  const n = suffixed(word) ?? ORDINAL_WORDS[word];
  if (n !== undefined) return n;
  return LAST_WORDS.has(word) ? Infinity : undefined;
}

/** Every item's place, or undefined when any item has none or two items claim the same place. */
function places(texts: readonly string[]): number[] | undefined {
  if (texts.length < 2) return undefined;
  const out: number[] = [];
  for (const t of texts) {
    const n = ordinalOf(t);
    if (n === undefined || out.includes(n)) return undefined;
    out.push(n);
  }
  // "Finally" alone next to one number is too little to go on.
  return out.filter(Number.isFinite).length >= 2 ? out : undefined;
}

/** True when every item is numbered and the numbers go up, in this order: 1, 2, 3 (or 2, 5, 9). */
export function inSequence(texts: readonly string[]): boolean {
  const n = places(texts);
  return !!n && n.every((x, i) => i === 0 || x > n[i - 1]!);
}

/**
 * True when every item is numbered and, in this order, the numbers go out of sequence: a screen
 * reader that reads them in this order says step 3 before step 1. False when any item has no
 * number of its own, or two share one: then whether the order matters is a person's call.
 */
export function sequenceBroken(texts: readonly string[]): boolean {
  const n = places(texts);
  return !!n && n.some((x, i) => i > 0 && x < n[i - 1]!);
}
