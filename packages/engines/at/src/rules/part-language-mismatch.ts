import type { RuleMeta } from '@clear-a11y/core';
import {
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

export interface PartSegment {
  /** Visible text of one block or one element with its own `lang`, without nested parts that have a different `lang`. */
  text: string;
  /** Effective `lang`: from the element itself or its nearest ancestor with one. */
  lang: string | null;
  /** True when the language comes from `<html lang>` (no closer `lang`). */
  inheritsPage: boolean;
  /** Visible text, or an image's name (`alt`, `aria-label`, `aria-labelledby`). */
  kind: 'text' | 'name';
}

export interface PartVerdict extends LanguageVerdict {
  /** The quoted phrase that reads differently, when it is a phrase inside the passage. */
  phrase?: string;
}

/**
 * Pure analysis for at/part-language-mismatch. A segment with its own `lang` is judged from 10
 * letters; a passage that only inherits the page's language from 40 letters, and only when the
 * page as a whole matched (otherwise at/page-language-mismatch reports the page). When the whole
 * segment matches, quoted phrases in it are judged on their own (15 letters, stricter margin,
 * always `needs-review`).
 */
export function detectPartLanguageMismatch(
  segment: PartSegment,
  detector: LanguageDetector,
  context: { pageMismatch: boolean },
): PartVerdict | null {
  if (segment.inheritsPage && context.pageMismatch) return null;
  const minLetters = segment.inheritsPage ? MIN_LETTERS_UNMARKED : MIN_LETTERS_DECLARED;
  const whole = judgeLanguage(segment.text, segment.lang, detector, { minLetters });
  if (whole) return whole;
  if (segment.kind !== 'text') return null;
  for (const phrase of quotedPhrases(segment.text)) {
    const verdict = judgeLanguage(phrase, segment.lang, detector, {
      minLetters: MIN_LETTERS_QUOTE,
      maxRatio: MAX_SCORE_RATIO_QUOTE,
    });
    if (verdict) return { ...verdict, tier: 'needs-review', phrase };
  }
  return null;
}
