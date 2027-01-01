import {
  capitalisedShare,
  cleanForDetection,
  closeLanguages,
  countLetters,
} from './content-language.js';
import { canonicalLanguage, type FallbackDetector } from './fallback-detector.js';

/**
 * Pure decisions for the fallback language check of at/page-language-mismatch (3.1.1, #209): when
 * eld can't judge the page's text, does a second detector confidently read it as a language other
 * than `lang`'s? Only ever `needs-review`. Thresholds were chosen so every correct-pattern fixture
 * and the W3C ACT language passing examples stay clean
 * (docs/decisions/2027-01-01-franc-min-fallback-language-detector.md).
 */

/**
 * Fewest letters the fallback judges. franc is weaker than eld on short text ("Fireworks over
 * Paris" reads as Portuguese), so it waits for a few sentences.
 */
export const MIN_LETTERS_FALLBACK = 80;
/**
 * The best language must lead the best language that isn't a close neighbour of it by at least
 * this much (scores run from 0 to 1, the best at 1). Text in a language franc doesn't know, such as
 * Welsh, scores nearly flat across several languages and is left alone.
 */
export const MIN_FALLBACK_MARGIN = 0.08;
/** `lang`'s language may score at most this much (the best language scores 1). */
/**
 * Characters of the text judged at most. franc reads only the first 2,048, and the page check
 * already caps a page's text near this; the cap keeps the cleaning linear on hostile input.
 */
export const MAX_FALLBACK_CHARS = 6000;
export const MAX_FALLBACK_DECLARED = 0.85;

/**
 * Pairs franc tells apart that are written almost alike, on top of `CLOSE_LANGUAGES`: Indonesian
 * and Malay. A mismatch inside a group is never reported.
 */
export const FALLBACK_CLOSE_LANGUAGES: readonly (readonly string[])[] = [['id', 'ms']];

/** True when two canonical codes are the same language or neighbours no check tells apart. */
export function closeForFallback(a: string, b: string): boolean {
  return (
    closeLanguages(a, b) || FALLBACK_CLOSE_LANGUAGES.some((g) => g.includes(a) && g.includes(b))
  );
}

export interface FallbackVerdict {
  /** `lang`'s language, in canonical form (`canonicalLanguage`). */
  declared: string;
  /** What the fallback detector reads the text as. */
  detected: string;
  /** Letters in the text after cleaning. */
  letters: number;
  /** `lang`'s language's score (the detected language scores 1). */
  declaredScore: number;
  /** The best language that isn't a close neighbour of the detected one, when there is one. */
  runnerUp?: string;
  /** How far the detected language leads `runnerUp` (1 when there is none). */
  margin: number;
  tier: 'needs-review';
}

/** Why the fallback didn't judge a text, or judged it too close to call. */
export type FallbackUnchecked =
  /** No usable `lang`. */
  | 'no-lang'
  /** Fewer than MIN_LETTERS_FALLBACK letters. */
  | 'too-little-text'
  /** Half the words or more are capitalised: names, products and titles. */
  | 'name'
  /** The detector scored nothing. */
  | 'unsure'
  /** The detector doesn't score `lang`'s language for this text (it doesn't know it). */
  | 'unknown-language'
  /** The best language leads the next one by less than MIN_FALLBACK_MARGIN. */
  | 'no-clear-winner'
  /** `lang`'s language scores above MAX_FALLBACK_DECLARED: too close to call. */
  | 'borderline';

export type FallbackAssessment =
  | { kind: 'mismatch'; verdict: FallbackVerdict }
  /** The detector reads `lang`'s language, or a close neighbour of it. */
  | { kind: 'match'; declared: string; letters: number }
  | { kind: 'unchecked'; reason: FallbackUnchecked };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Does the fallback detector read `text` as a language other than `lang`'s, confidently? A
 * mismatch needs MIN_LETTERS_FALLBACK letters (after addresses and digits are removed), fewer than
 * half the words capitalised, a detected language that isn't `lang`'s or a close neighbour, a
 * lead of MIN_FALLBACK_MARGIN over the next language, and `lang`'s language scored (so the
 * detector knows it) at MAX_FALLBACK_DECLARED or less.
 */
export function assessFallback(
  text: string,
  lang: string | null | undefined,
  fallback: FallbackDetector,
): FallbackAssessment {
  const declared = canonicalLanguage((lang ?? '').trim().split(/[-_]/)[0]);
  if (!declared) return { kind: 'unchecked', reason: 'no-lang' };
  const clean = cleanForDetection(text.slice(0, MAX_FALLBACK_CHARS));
  const letters = countLetters(clean);
  if (letters < MIN_LETTERS_FALLBACK) return { kind: 'unchecked', reason: 'too-little-text' };
  if (capitalisedShare(clean) >= 0.5) return { kind: 'unchecked', reason: 'name' };
  const ranked = fallback.rank(clean);
  const top = ranked[0];
  if (!top) return { kind: 'unchecked', reason: 'unsure' };
  const [detected, best] = top;
  if (closeForFallback(detected, declared)) return { kind: 'match', declared, letters };
  const own = ranked.find(([l]) => closeForFallback(l, declared));
  if (!own) return { kind: 'unchecked', reason: 'unknown-language' };
  const runner = ranked.find(([l]) => !closeForFallback(l, detected));
  const margin = best - (runner?.[1] ?? 0);
  if (margin < MIN_FALLBACK_MARGIN) return { kind: 'unchecked', reason: 'no-clear-winner' };
  if (own[1] > MAX_FALLBACK_DECLARED) return { kind: 'unchecked', reason: 'borderline' };
  return {
    kind: 'mismatch',
    verdict: {
      declared,
      detected,
      letters,
      declaredScore: round(own[1]),
      ...(runner ? { runnerUp: runner[0] } : {}),
      margin: round(runner ? margin : 1),
      tier: 'needs-review',
    },
  };
}
