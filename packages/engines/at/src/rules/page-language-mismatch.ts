import type { RuleMeta } from '@clear-a11y/core';
import {
  judgeLanguage,
  MIN_LETTERS_DECLARED,
  type LanguageVerdict,
} from '../lib/content-language.js';
import type { LanguageDetector } from '../lib/language-detector.js';

export const pageLanguageMismatchRule: RuleMeta = {
  id: 'at/page-language-mismatch',
  engine: 'engine-at',
  wcag: ['3.1.1'],
  tier: 'likely',
  title: 'Page text is not in the language set on the page',
  description:
    "The page's text reads as one language, but `<html lang>` names another. Screen readers pick their voice and pronunciation rules from `lang`, so the whole page is read with the wrong accent, often too garbled to follow; braille translation and browser translation go wrong too.",
  fix: 'Set `lang` on the `<html>` element to the language most of the page is written in (for example `lang="en"`). Mark any passage in another language with its own `lang`.',
};

export interface PageLanguageInput {
  /** The page's `lang`: `<html lang>`, or `<body lang>` when `<html>` has none. */
  lang: string | null;
  /**
   * Text that takes the page's language, in reading order: visible text with no closer `lang`, and
   * the names of images that inherit it.
   */
  texts: string[];
}

/**
 * Pure analysis for at/page-language-mismatch: all the text that takes the page's `lang`, read as
 * one piece, is in a different language. Text with its own `lang` doesn't count here (3.1.2 covers
 * it). `likely` for 60 letters or more with a clear result, otherwise `needs-review`.
 */
export function detectPageLanguageMismatch(
  input: PageLanguageInput,
  detector: LanguageDetector,
): LanguageVerdict | null {
  const text = input.texts.join(' ');
  return judgeLanguage(text, input.lang, detector, { minLetters: MIN_LETTERS_DECLARED });
}
