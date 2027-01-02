import type { RuleMeta } from '@clear-a11y/core';
import { hasCaptchaPurpose } from './captcha-purpose-missing.js';

export const captchaAltAnswerRule: RuleMeta = {
  id: 'at/captcha-alt-answer',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: "CAPTCHA image's alt text may give the answer",
  description:
    'The alt text of a home-grown CAPTCHA image is a short, random-looking string ("x7K9pQ"), which is most likely the answer itself. That defeats the CAPTCHA for bots, and it still doesn\'t tell screen reader users what the image is for. WCAG 1.1.1 asks for a text alternative that identifies the CAPTCHA and its purpose, not its content.',
  fix: 'Replace the alt text with what the image is for, never its characters: alt="CAPTCHA security check: type the characters in this image. An audio version is below." Offer an audio version or another way past the check.',
};

/** The yes/no question a person answers for at/captcha-alt-answer. */
export const CAPTCHA_ALT_ANSWER_QUESTION =
  'The alt text of this CAPTCHA image is a short, random-looking string. Is it the answer to the CAPTCHA?';

/** Shortest and longest alt text read as a possible answer. */
const MIN_ANSWER = 3;
const MAX_ANSWER = 12;

const isLetter = (ch: string) => ch.toLowerCase() !== ch.toUpperCase();
const isDigit = (ch: string) => ch >= '0' && ch <= '9';
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

/**
 * Pure: true when alt text looks like a CAPTCHA's answer: 3 to 12 letters and digits with no
 * spaces or punctuation, and random-looking: letters mixed with digits ("x7K9pQ"), upper and
 * lower case mixed after the first letter ("kPqRt"), or four or more letters with no vowel
 * ("bkrtz"). Ordinary words ("Code", "CAPTCHA") and phrases are not answers.
 */
export function looksLikeAnswer(alt: string): boolean {
  const text = alt.trim();
  if (text.length < MIN_ANSWER || text.length > MAX_ANSWER) return false;
  const chars = [...text];
  if (!chars.every((ch) => isLetter(ch) || isDigit(ch))) return false;
  if (hasCaptchaPurpose(text)) return false;
  const letters = chars.filter(isLetter);
  const digits = chars.filter(isDigit);
  if (letters.length > 0 && digits.length > 0) return true;
  const rest = letters.slice(1);
  const hasUpper = rest.some((ch) => ch !== ch.toLowerCase());
  const hasLower = rest.some((ch) => ch !== ch.toUpperCase());
  if (hasUpper && hasLower) return true;
  return letters.length >= 4 && !letters.some((ch) => VOWELS.has(ch.toLowerCase()));
}
