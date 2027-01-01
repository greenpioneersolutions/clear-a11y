import type { RuleMeta } from '@clear-a11y/core';
import {
  assessLanguage,
  cleanForDetection,
  countLetters,
  judgeLanguage,
  MIN_LETTERS_DECLARED,
  type LanguageAssessment,
  primaryLanguage,
  type LanguageVerdict,
} from '../lib/content-language.js';
import {
  claimsFor,
  combineClaims,
  type ClaimsVerdict,
  type LanguageClaim,
} from '../lib/language-claims.js';
import type { FallbackDetector } from '../lib/fallback-detector.js';
import { assessFallback, type FallbackVerdict } from '../lib/fallback-language.js';
import type { LanguageDetector } from '../lib/language-detector.js';
import { judgeScript, writtenIn, type ScriptVerdict } from '../lib/language-script.js';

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
  /** The page's other language claims (`languageClaims`), when they were read. */
  claims?: LanguageClaim[];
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

/** What at/page-language-mismatch found, and on what basis. */
export type PageLanguageResult =
  /** The detector reads the text as another language. */
  | { basis: 'detector'; verdict: LanguageVerdict; agreeing: LanguageClaim[] }
  /**
   * The text is written in a script the page's language isn't written in. `detected` is the
   * detector's reading when it reliably names a language written in that script.
   */
  | { basis: 'script'; verdict: ScriptVerdict; detected?: string; agreeing: LanguageClaim[] }
  /**
   * eld couldn't judge the text (`primary` says why), and the fallback detector confidently reads
   * it as another language. Always `needs-review`.
   */
  | {
      basis: 'fallback';
      verdict: FallbackVerdict;
      primary: FallbackTrigger;
      agreeing: LanguageClaim[];
    }
  /** The text couldn't settle it, and the page's other language claims disagree with `lang`. */
  | { basis: 'claims'; verdict: ClaimsVerdict };

/** Why eld couldn't judge the text, in the cases the fallback detector is asked about. */
export type FallbackTrigger = 'unsupported-language' | 'unsure';

/**
 * Pure analysis for at/page-language-mismatch with every signal (#209), in order of certainty:
 * 1. the script check: the text's letters are mostly in a script `lang`'s language isn't written
 *    in (`likely` from 10 letters, `needs-review` from 5);
 * 2. the detector, as in `detectPageLanguageMismatch`;
 * 3. the fallback detector, when given and eld couldn't judge the text because it doesn't know
 *    `lang`'s language or isn't sure (`assessFallback`, always `needs-review`);
 * 4. the page's other language claims, when the text didn't settle it (`needs-review`).
 * `agreeing` lists the claims that name the language found, for evidence.
 */
export function detectPageLanguage(
  input: PageLanguageInput,
  detector: LanguageDetector,
  fallback?: FallbackDetector,
): PageLanguageResult | null {
  const text = input.texts.join(' ');
  const claims = input.claims ?? [];
  const assessment = assessLanguage(text, input.lang, detector, {
    minLetters: MIN_LETTERS_DECLARED,
  });
  const script = judgeScript(text, input.lang);
  if (script) {
    // The detector's reading, when it names a language written in the script found.
    const reading =
      assessment.kind === 'mismatch'
        ? assessment.verdict.detected
        : assessment.kind === 'borderline'
          ? assessment.detected
          : undefined;
    const detected = reading && writtenIn(reading, script.foundScript) ? reading : undefined;
    return {
      basis: 'script',
      verdict: script,
      ...(detected ? { detected } : {}),
      agreeing: detected ? claimsFor(claims, detected) : [],
    };
  }
  if (assessment.kind === 'mismatch')
    return {
      basis: 'detector',
      verdict: assessment.verdict,
      agreeing: claimsFor(claims, assessment.verdict.detected),
    };
  const trigger = fallbackTrigger(assessment);
  if (fallback && trigger) {
    const second = assessFallback(text, input.lang, fallback);
    if (second.kind === 'mismatch')
      return {
        basis: 'fallback',
        verdict: second.verdict,
        primary: trigger,
        agreeing: claimsFor(claims, second.verdict.detected),
      };
  }
  const fromClaims = combineClaims(input.lang, claims, assessment);
  return fromClaims ? { basis: 'claims', verdict: fromClaims } : null;
}

/** Pure: the reason eld gave for not judging the text, when the fallback detector may be asked. */
function fallbackTrigger(assessment: LanguageAssessment): FallbackTrigger | null {
  if (assessment.kind !== 'unchecked') return null;
  return assessment.reason === 'unsupported-language' || assessment.reason === 'unsure'
    ? assessment.reason
    : null;
}

/**
 * Why at/page-language-mismatch couldn't check the page's language against its text (#209):
 * - `unsupported-language`: `lang` names a language eld doesn't know (Welsh, Irish, Swahili and
 *   others), and the fallback detector, when given, didn't read the text either way. The script
 *   check may have passed, but the language itself is unconfirmed.
 * - `too-little-text`: the text that takes the page's language has fewer letters than the
 *   detector needs.
 */
export type PageLanguageGap = 'unsupported-language' | 'too-little-text';

/**
 * Pure: the gap to record when at/page-language-mismatch couldn't judge the page, or null when it
 * could (a finding, or text the detector read). Only when no signal found a problem: a script,
 * detector or claims finding settles the page. A page with no usable `lang` isn't a gap here
 * (engine-static reports a missing or invalid `lang`), and neither is text the detector read
 * without a clear answer (a name, an unsure or borderline result): it was checked. A page in a
 * language eld doesn't know is checked when the fallback detector reads it as that language.
 */
export function pageLanguageGap(
  input: PageLanguageInput,
  detector: LanguageDetector,
  fallback?: FallbackDetector,
): PageLanguageGap | null {
  const declared = primaryLanguage(input.lang);
  if (!declared) return null;
  // The same order as `assessLanguage`, without running the detector on long text.
  const gap: PageLanguageGap | null = !detector.languages.has(declared)
    ? 'unsupported-language'
    : countLetters(cleanForDetection(input.texts.join(' '))) < MIN_LETTERS_DECLARED
      ? 'too-little-text'
      : null;
  if (!gap) return null;
  if (detectPageLanguage(input, detector, fallback)) return null;
  if (
    gap === 'unsupported-language' &&
    fallback &&
    assessFallback(input.texts.join(' '), input.lang, fallback).kind === 'match'
  )
    return null;
  return gap;
}
