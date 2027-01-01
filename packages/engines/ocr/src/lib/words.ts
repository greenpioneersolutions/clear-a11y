/**
 * Pure word handling for OCR output (ADR 0037): which words are confident enough to act on, how
 * they compare with an image's text alternative, and the text shared as evidence. No browser or
 * OCR code here, so it unit-tests on recorded OCR output. OCR text is page content: untrusted
 * input, always bounded, and never read with a backtracking regular expression.
 */

/** One word as the OCR engine read it. */
export interface OcrWord {
  /** The word as read, punctuation included ("coats,"). */
  text: string;
  /** Tesseract's confidence for the word, 0 to 100. */
  confidence: number;
}

/** A word counts only at this OCR confidence or more (Tesseract's 0 to 100 scale). */
export const MIN_WORD_CONFIDENCE = 80;
/** A word counts only with at least this many letters: "20%", "on" and "&" don't. */
export const MIN_WORD_LETTERS = 3;
/** The least confident words an image must hold before a rule says it shows text. */
export const MIN_WORDS = 3;
/** The longest OCR text kept in evidence and observations, in characters. */
export const MAX_OCR_TEXT = 500;
/** Longest word read; longer runs are OCR noise and are cut before they are compared. */
const MAX_WORD = 64;
/** Longest text alternative compared, in characters. */
const MAX_ALT = 2_000;

const isLetter = (ch: string) => /\p{L}/u.test(ch);
const isWordChar = (ch: string) => /[\p{L}\p{N}]/u.test(ch);

/** The letters in a word, counted one by one. */
export function letterCount(word: string): number {
  let n = 0;
  for (const ch of word.slice(0, MAX_WORD)) if (isLetter(ch)) n++;
  return n;
}

/**
 * A word in the form words are compared in: lower case, letters and digits only, so "Coats," and
 * "COATS" are both "coats". Apostrophes are dropped ("Don't" is "dont").
 */
export function normalizeWord(word: string): string {
  let out = '';
  for (const ch of word.slice(0, MAX_WORD)) if (isWordChar(ch)) out += ch;
  return out.toLowerCase();
}

/**
 * The words of a piece of text (an alt text, a caption), normalised: split at every character that
 * is neither a letter nor a digit, apostrophes excepted ("don't" stays one word).
 */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  let current = '';
  for (const ch of text.slice(0, MAX_ALT)) {
    if (isWordChar(ch)) current += ch;
    else if (ch === "'" || ch === '’') continue;
    else if (current) {
      out.push(current.toLowerCase());
      current = '';
    }
  }
  if (current) out.push(current.toLowerCase());
  return out;
}

/**
 * The words that count: at least `MIN_WORD_LETTERS` letters and at least `minConfidence` OCR
 * confidence. Photos, charts and stylised lettering read as low-confidence junk and drop out here.
 */
export function confidentWords(
  words: readonly OcrWord[],
  minConfidence = MIN_WORD_CONFIDENCE,
): OcrWord[] {
  return words.filter(
    (w) =>
      Number.isFinite(w.confidence) &&
      w.confidence >= minConfidence &&
      letterCount(normalizeWord(w.text)) >= MIN_WORD_LETTERS,
  );
}

/** True when `word` and `other` are the same word, allowing a plural "s" on either side. */
function sameWord(word: string, other: string): boolean {
  return word === other || word === `${other}s` || other === `${word}s`;
}

/** The words among `words` that the text (an alt text or a caption) doesn't contain. */
export function missingFrom(words: readonly OcrWord[], text: string): OcrWord[] {
  const said = wordsOf(text);
  return words.filter((w) => {
    const word = normalizeWord(w.text);
    return !said.some((s) => sameWord(word, s));
  });
}

/** The words joined by spaces, cut to `MAX_OCR_TEXT` characters with an ellipsis. */
export function ocrText(words: readonly OcrWord[]): string {
  const text = words
    .map((w) => w.text.slice(0, MAX_WORD).trim())
    .filter(Boolean)
    .join(' ');
  return text.length > MAX_OCR_TEXT ? `${text.slice(0, MAX_OCR_TEXT - 1)}…` : text;
}

/** The mean confidence of the words, rounded to a whole number; 0 for none. */
export function meanConfidence(words: readonly OcrWord[]): number {
  if (words.length === 0) return 0;
  return Math.round(words.reduce((sum, w) => sum + w.confidence, 0) / words.length);
}
