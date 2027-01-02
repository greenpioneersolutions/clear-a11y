import type { RuleMeta } from '@clear-a11y/core';
import {
  cleanForDetection,
  closeLanguages,
  countLetters,
  looksLikeName,
  MIN_LETTERS_DECLARED,
  primaryLanguage,
} from '../lib/content-language.js';
import type { LanguageDetector } from '../lib/language-detector.js';

export const frameLanguageMissingRule: RuleMeta = {
  id: 'at/frame-language-missing',
  engine: 'engine-at',
  wcag: ['3.1.1'],
  tier: 'needs-review',
  title: 'Framed document has no language',
  description:
    "A same-origin frame shows text, but the document inside it has no `lang`. A frame doesn't take the language of the page around it, so screen readers may read the frame's text with the user's default voice and pronunciation rules, which can be too garbled to follow when that isn't the text's language.",
  fix: 'Add `lang` to the `<html>` element of the framed document, set to the language of its text (for example `<html lang="en">`). For a `srcdoc` frame, put it in the `srcdoc` markup. A `lang` on the `<iframe>` element itself does not reach the document inside it.',
};

/**
 * Fewest letters of visible text a frame needs to be reported: the same floor as the page check's
 * (`MIN_LETTERS_DECLARED`). Empty frames (ad slots, tracking frames) and a lone icon have no text
 * to read in the wrong voice.
 */
export const MIN_FRAME_LETTERS = MIN_LETTERS_DECLARED;

/** What engine-at reads about one same-origin frame's document. */
export interface FrameLanguageInput {
  /** `lang` on the framed document's `<html>`, or null when it has none. */
  htmlLang: string | null;
  /** `xml:lang` on the framed document's `<html>`, or null. */
  xmlLang: string | null;
  /** `lang` on the framed document's `<body>`, or null. */
  bodyLang: string | null;
  /** The framed document's visible text (capped). */
  text: string;
  /** The `<iframe>` is drawn (not hidden, not zero size) and not under `aria-hidden` or `inert`. */
  visible: boolean;
  /** The framed document's root is an HTML `<html>` element (not an SVG or XML document). */
  htmlRoot: boolean;
}

const hasValue = (v: string | null) => (v ?? '').trim() !== '';

/**
 * Pure analysis for at/frame-language-missing (3.1.1, #562): a visible same-origin frame whose
 * document has no usable `lang` (none, or empty, on both `<html>` and `<body>`; `xml:lang` counts,
 * as axe's `html-has-lang` counts it) and at least MIN_FRAME_LETTERS letters of text. A `lang`
 * that is set but not a valid code is engine-static's business on a top-level page, so it isn't
 * reported here.
 */
export function detectFrameLanguageMissing(input: FrameLanguageInput): boolean {
  if (!input.visible || !input.htmlRoot) return false;
  if (hasValue(input.htmlLang) || hasValue(input.xmlLang) || hasValue(input.bodyLang)) return false;
  return countLetters(cleanForDetection(input.text)) >= MIN_FRAME_LETTERS;
}

/**
 * Pure: the language to suggest for a frame's document, when the detector reads its text reliably
 * (the same letter floor and name guard as the page check), or null. Only a hint for the message
 * and the question: it never changes the finding.
 */
export function suggestFrameLanguage(text: string, detector: LanguageDetector): string | null {
  const clean = cleanForDetection(text);
  const letters = countLetters(clean);
  if (letters < MIN_LETTERS_DECLARED) return null;
  if (letters < 60 && looksLikeName(clean)) return null;
  const guess = detector.detect(clean);
  return guess.reliable && guess.language ? guess.language : null;
}

/**
 * Pure: the `lang` value to put in the fix: the detector's reading, else the page's own language
 * when it has one, else null. The page's `lang` is only offered when the detector didn't read the
 * text as another language.
 */
export function frameLangToSuggest(
  detected: string | null,
  pageLang: string | null | undefined,
): string | null {
  const page = primaryLanguage(pageLang);
  if (detected) return page && closeLanguages(page, detected) ? (pageLang ?? '').trim() : detected;
  return page ? (pageLang ?? '').trim() : null;
}
