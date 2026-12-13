import type { LanguageDetector, LanguageGuess } from '../src/lib/language-detector.js';

/** A detector that returns a fixed guess, so language decisions are tested without the n-gram model. */
export function stubDetector(guess: Partial<LanguageGuess> = {}): LanguageDetector & {
  seen: string[];
} {
  const seen: string[] = [];
  return {
    name: 'stub',
    languages: new Set(['en', 'fr', 'nl', 'de', 'da', 'no', 'cs', 'sk']),
    seen,
    detect(text) {
      seen.push(text);
      return { language: 'en', scores: { en: 0.8, fr: 0.4 }, reliable: true, ...guess };
    },
  };
}
