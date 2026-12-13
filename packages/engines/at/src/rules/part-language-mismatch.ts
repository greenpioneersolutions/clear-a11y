import type { RuleMeta } from '@clear-a11y/core';
import {
  cleanForDetection,
  countLetters,
  judgeLanguage,
  MAX_SCORE_RATIO_QUOTE,
  MIN_LETTERS_DECLARED,
  MIN_LETTERS_QUOTE,
  MIN_LETTERS_UNMARKED,
  quotedPhrases,
  type LanguageVerdict,
} from '../lib/content-language.js';
import type { LanguageDetector } from '../lib/language-detector.js';

export const partLanguageMismatchRule: RuleMeta = {
  id: 'at/part-language-mismatch',
  engine: 'engine-at',
  wcag: ['3.1.2'],
  tier: 'likely',
  title: 'A passage is not in the language set for it',
  description:
    "A passage reads as a different language from the `lang` it has: either it has its own `lang` that names the wrong language, or it is in another language and has no `lang`, so it inherits the page's. Screen readers read it with the wrong voice and pronunciation rules, which can make it impossible to understand.",
  fix: 'Put `lang` on the element that holds the passage, naming the language it is written in (for example `<span lang="fr">`). If the element already has a `lang`, correct it. Proper names, technical terms and words that have become part of the surrounding language don\'t need their own `lang`.',
};

export interface PartInput {
  /** The element's `lang` attribute. */
  lang: string | null;
  /**
   * The text this `lang` covers, in reading order: the element's visible text and image names,
   * without nested parts that have a `lang` of their own.
   */
  texts: string[];
}

export interface PassageInput {
  /** One block's text, or one image's name, that inherits its language from an ancestor. */
  text: string;
  /** The inherited `lang`. */
  lang: string | null;
  kind: 'text' | 'name';
}

export interface PartVerdict extends LanguageVerdict {
  /** The quoted phrase that reads differently, when it is a phrase inside the passage. */
  phrase?: string;
}

/**
 * Pure analysis for an element with its own `lang` (other than the page's): all the text that
 * `lang` covers, read as one piece, from 10 letters. The author made a claim about exactly this
 * text, so short text is enough to ask about.
 */
export function detectPartLanguageMismatch(
  input: PartInput,
  detector: LanguageDetector,
): LanguageVerdict | null {
  return judgeLanguage(input.texts.join(' '), input.lang, detector, {
    minLetters: MIN_LETTERS_DECLARED,
  });
}

/**
 * Pure analysis for one passage inside an element whose text matched as a whole (the page, or a
 * part): judged from 40 letters, because shorter strings are mostly names, dishes and brands. When
 * a long enough passage matches, its quoted phrases are judged on their own (15 letters, stricter
 * margin, always `needs-review`).
 */
export function detectPassageLanguageMismatch(
  input: PassageInput,
  detector: LanguageDetector,
): PartVerdict | null {
  const options = { minLetters: MIN_LETTERS_UNMARKED };
  const whole = judgeLanguage(input.text, input.lang, detector, options);
  if (whole) return whole;
  if (input.kind !== 'text' || countLetters(cleanForDetection(input.text)) < MIN_LETTERS_UNMARKED)
    return null;
  for (const phrase of quotedPhrases(input.text)) {
    const verdict = judgeLanguage(phrase, input.lang, detector, {
      minLetters: MIN_LETTERS_QUOTE,
      maxRatio: MAX_SCORE_RATIO_QUOTE,
    });
    if (verdict) return { ...verdict, tier: 'needs-review', phrase };
  }
  return null;
}
