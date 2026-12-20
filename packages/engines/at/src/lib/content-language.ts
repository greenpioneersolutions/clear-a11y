import type { LanguageDetector } from './language-detector.js';

/**
 * Pure decisions shared by at/page-language-mismatch (3.1.1) and at/part-language-mismatch
 * (3.1.2): does a piece of text read as a different language from the `lang` it inherits?
 * Thresholds were chosen against the W3C ACT and GDS language examples and every seeded page
 * (docs/decisions/2026-12-13-content-language-is-checked-with-an-offline-n-gram-detector.md).
 */

/** Fewest letters for all the text an element's `lang` covers, read as one piece (the page, or a part). */
export const MIN_LETTERS_DECLARED = 10;
/**
 * Fewest letters for a single passage that only inherits its language from an ancestor (the page,
 * or a wrapper such as `<main lang>`). Shorter text where the whole matches is mostly names, dishes,
 * brands and product names.
 */
export const MIN_LETTERS_UNMARKED = 40;
/** Fewest letters for a quoted phrase, judged inside a passage that has MIN_LETTERS_UNMARKED and matched. */
export const MIN_LETTERS_QUOTE = 15;
/**
 * From this many letters on, a clear result is `likely` (unless most words are capitalised);
 * shorter text is `needs-review`.
 */
export const LONG_LETTERS = 60;
/** The declared language must score at most this share of the detected language's score. */
export const MAX_SCORE_RATIO = 0.85;
/** Stricter share for quoted phrases, which are short and often names or titles. */
export const MAX_SCORE_RATIO_QUOTE = 0.7;
/** Share at or below which a long passage is `likely`. */
export const LIKELY_SCORE_RATIO = 0.7;
/** Up to this many words, text where every word is capitalised is treated as a name or title. */
const MAX_NAME_WORDS = 6;

/**
 * Languages close enough that short text can't tell them apart (and that are often written in
 * each other's spelling). A mismatch inside one group is never reported.
 */
export const CLOSE_LANGUAGES: readonly (readonly string[])[] = [
  ['da', 'no', 'sv'],
  ['cs', 'sk'],
  ['hr', 'sr', 'bs'],
];

/** Old or alternative primary subtags, mapped to the codes the detector uses. */
const ALIASES: Record<string, string> = { nb: 'no', nn: 'no', iw: 'he', fil: 'tl', mo: 'ro' };

/**
 * Languages the detector knows in one script only. Text in another script (Punjabi in Shahmukhi,
 * Serbian in Latin, Kurdish in Latin) can't be judged against them: it reads as a neighbour.
 */
const SINGLE_SCRIPT: Record<string, RegExp> = {
  sr: /\p{Script=Cyrillic}/gu,
  ku: /\p{Script=Arabic}/gu,
  az: /\p{Script=Latin}/gu,
  ms: /\p{Script=Latin}/gu,
  pa: /\p{Script=Gurmukhi}/gu,
};

/** True when the declared language's model covers the script most of the text is written in. */
export function scriptFits(text: string, declared: string): boolean {
  const script = SINGLE_SCRIPT[declared];
  if (!script) return true;
  const letters = countLetters(text);
  return letters > 0 && (text.match(script)?.length ?? 0) * 2 >= letters;
}

/** Lower-case primary subtag of a language tag ("en-GB" → "en"), or null when there is none. */
export function primaryLanguage(tag: string | null | undefined): string | null {
  const primary = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (!/^[a-z]{2,3}$/.test(primary)) return null;
  return ALIASES[primary] ?? primary;
}

export function closeLanguages(a: string, b: string): boolean {
  return a === b || CLOSE_LANGUAGES.some((g) => g.includes(a) && g.includes(b));
}

/** Text with web addresses, e-mail addresses and digits removed: they say nothing about language. */
export function cleanForDetection(text: string): string {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/\S+@\S+\.\S+/g, ' ')
    .replace(/\p{N}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countLetters(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

/** Short text where every word starts with a capital: a name, a title or a label, not prose. */
export function looksLikeName(text: string): boolean {
  const words = text.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  if (!words.length || words.length > MAX_NAME_WORDS) return false;
  return words.every((w) => /^\p{Lu}/u.test(w));
}

/** Share of words that start with a capital letter (names, product names and titles are capitalised). */
export function capitalisedShare(text: string): number {
  const words = text.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  return words.length ? words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length : 0;
}

/**
 * Phrases in quotation marks (“…”, „…“, «…», "…"), in order. A straight quote only opens after a
 * space, a bracket or a dash and only closes before one or punctuation, so inch and second marks
 * (27" screen) don't pair up.
 */
export function quotedPhrases(text: string): string[] {
  const QUOTES = [
    /“([^“”]{3,}?)”/g,
    /„([^„“”]{3,}?)[“”]/g,
    /«([^«»]{3,}?)»/g,
    /(?<=^|[\s([{—–-])"(?=\S)([^"]{3,}?)(?<=\S)"(?=$|[\s.,;:!?)\]}—–-])/g,
  ];
  const found: Array<{ at: number; phrase: string }> = [];
  for (const re of QUOTES)
    for (const m of text.matchAll(re)) {
      const phrase = (m[1] ?? '').trim();
      if (phrase) found.push({ at: m.index, phrase });
    }
  return found.sort((a, b) => a.at - b.at).map((f) => f.phrase);
}

export interface LanguageVerdict {
  /** Primary subtag of the effective `lang`. */
  declared: string;
  /** What the detector reads the text as. */
  detected: string;
  /** Letters in the text after cleaning. */
  letters: number;
  /** The declared language's score as a share of the detected language's (0 when not scored). */
  ratio: number;
  tier: 'likely' | 'needs-review';
}

export interface JudgeOptions {
  minLetters: number;
  maxRatio?: number;
}

/**
 * Does `text` read as a different language from `lang`? Returns null when it matches, when the
 * text is too short or looks like a name, when the declared language isn't one the detector
 * knows, or when the detector isn't sure.
 */
export function judgeLanguage(
  text: string,
  lang: string | null | undefined,
  detector: LanguageDetector,
  options: JudgeOptions,
): LanguageVerdict | null {
  const declared = primaryLanguage(lang);
  if (!declared || !detector.languages.has(declared)) return null;
  const clean = cleanForDetection(text);
  const letters = countLetters(clean);
  if (letters < options.minLetters || !scriptFits(clean, declared)) return null;
  if (letters < LONG_LETTERS && looksLikeName(clean)) return null;
  const guess = detector.detect(clean);
  if (!guess.reliable || !guess.language || closeLanguages(guess.language, declared)) return null;
  const top = guess.scores[guess.language] ?? 0;
  if (top <= 0) return null;
  const ratio = (guess.scores[declared] ?? 0) / top;
  if (ratio > (options.maxRatio ?? MAX_SCORE_RATIO)) return null;
  return {
    declared,
    detected: guess.language,
    letters,
    ratio: Math.round(ratio * 100) / 100,
    // Mostly capitalised words read as names (products, places, people): a person decides.
    tier:
      letters >= LONG_LETTERS && ratio <= LIKELY_SCORE_RATIO && capitalisedShare(clean) < 0.5
        ? 'likely'
        : 'needs-review',
  };
}

const displayNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** "French (fr)" for a code, or the code alone when the runtime has no name for it. */
export function languageName(code: string): string {
  let name: string | undefined;
  try {
    name = displayNames.of(code);
  } catch {
    name = undefined;
  }
  return name && name !== code ? `${name} (${code})` : code;
}
