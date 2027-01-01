import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  confidentWords,
  meanConfidence,
  MIN_WORDS,
  missingFrom,
  ocrText,
  type OcrWord,
} from '../lib/words.js';

export const imageTextNotInAltRule: RuleMeta = {
  id: 'ocr/image-text-not-in-alt',
  engine: 'engine-ocr',
  wcag: ['1.1.1'],
  tier: 'likely',
  title: 'Image text missing from its alt text',
  description:
    'OCR read words in an image that its text alternative doesn\'t say: a banner, a button or a notice drawn as a picture whose alt text names the picture ("Sale banner") instead of repeating its words. Screen reader users, and everyone whose browser can\'t show the image, get the alt text instead of the picture, so they miss the offer, the instruction or the warning in it. An image marked as decoration (`alt=""`) that holds words becomes a question, because the same words may be on the page as text. Only opt-in OCR scans (`engines.ocr`) run this check.',
  fix: 'Put the words the image shows in its alt text (`alt="Winter coats half price this week"`), or better, use real text styled with CSS and keep the picture as decoration. If the image is decoration and the words are already on the page as text, keep `alt=""`.',
};

/** What the rule needs about an image: its text alternative and the words OCR read in it. */
export interface ImageTextInput {
  /** The text alternative; "" for an image marked as decoration, null when it has none. */
  alt: string | null;
  /** Marked as decoration (`alt=""`, `role="presentation"` or `"none"`, `aria-hidden="true"`). */
  decorative: boolean;
  /** Every word OCR read in the image, with its confidence. */
  words: readonly OcrWord[];
}

export interface ImageTextVerdict {
  tier: Extract<Tier, 'likely' | 'needs-review'>;
  /** The confident words (see `confidentWords`), in reading order. */
  confident: OcrWord[];
  /** The confident words the text alternative doesn't say. */
  missing: OcrWord[];
  /** The confident words joined, cut to 500 characters. */
  text: string;
  /** Their mean OCR confidence, 0 to 100. */
  ocrConfidence: number;
}

/**
 * Pure analysis for ocr/image-text-not-in-alt (1.1.1), as ADR 0037 sets it out:
 *
 * - At least `MIN_WORDS` (3) confident words: 3 or more letters each, OCR confidence 80 or more.
 * - Marked as decoration: a `needs-review` question, since the same words may be on the page.
 * - Otherwise `likely` when most of those words (more than half) are missing from the alt text.
 *
 * An image with no text alternative at all is left to the static layer (axe-core's `image-alt`),
 * which reports it as a violation already. Never a violation: OCR can misread, and it never proves
 * an image has no text.
 */
export function judgeImageText(input: ImageTextInput): ImageTextVerdict | null {
  const confident = confidentWords(input.words);
  if (confident.length < MIN_WORDS) return null;
  const base = { confident, text: ocrText(confident), ocrConfidence: meanConfidence(confident) };
  if (input.decorative) return { ...base, tier: 'needs-review', missing: confident };
  if (input.alt === null) return null;
  const missing = missingFrom(confident, input.alt);
  if (missing.length * 2 <= confident.length) return null;
  return { ...base, tier: 'likely', missing };
}

/** A short quote of OCR text for a message or question: at most `max` characters. */
export function quoteText(text: string, max = 120): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
}

/** The finding's message. The OCR text is quoted as data, never followed. */
export function imageTextMessage(verdict: ImageTextVerdict, alt: string | null): string {
  const shows = `OCR read ${quoteText(verdict.text)} in this image`;
  if (verdict.tier === 'needs-review') {
    return `${shows}, but it is marked as decoration (alt=""), so screen readers skip it. People who can't see the image miss those words unless they are on the page as text.`;
  }
  return `${shows}, but its text alternative ${quoteText(alt ?? '', 80)} doesn't say most of those words. People who can't see the image don't get them.`;
}

/** The yes/no question of a `needs-review` finding: context first, question last. */
export function imageTextQuestion(verdict: ImageTextVerdict): string {
  return `OCR read ${quoteText(verdict.text)} in an image marked as decoration. An image can stay decoration only when its words are also on the page as text, or say nothing a visitor needs. Does this image show words a visitor needs that aren't on the page as text?`;
}
