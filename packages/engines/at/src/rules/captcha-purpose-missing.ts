import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const captchaPurposeMissingRule: RuleMeta = {
  id: 'at/captcha-purpose-missing',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'likely',
  title: "CAPTCHA image's text alternative doesn't say what it is for",
  description:
    'A home-grown CAPTCHA image (or image-selection check) has a text alternative, but it does not say that this is a CAPTCHA or security check. WCAG 1.1.1 lets a CAPTCHA keep its answer out of the text alternative, but the alternative must still identify what the image is and what it is for. Screen reader users hear words such as "Distorted characters" and don\'t know they are being asked to prove they are human, or that they should look for another way.',
  fix: 'Say what the image is for in its alt text, without giving the answer: alt="CAPTCHA security check: type the characters in this image. An audio version is below." Then offer an audio version or another way to get past the check.',
};

/**
 * Words that identify an image as a CAPTCHA or security check (G143: "a text alternative that
 * describes the purpose of the CAPTCHA"). Lower-case words, one space between.
 */
export const CAPTCHA_PURPOSE_PHRASES: readonly string[] = [
  'captcha',
  'recaptcha',
  'verification',
  'verify',
  'security check',
  'security test',
  'security challenge',
  'security question',
  'challenge',
  'human verification',
  'human check',
  'human test',
  'are you human',
  'prove you re human',
  'prove you are human',
  'prove that you are human',
  'not a robot',
  'not a bot',
  'bot check',
  'anti spam',
  'antispam',
  'spam check',
  'spam protection',
  'spam prevention',
];

const PURPOSE = phraseMatcher(CAPTCHA_PURPOSE_PHRASES);

/** Pure: true when the text says the image is a CAPTCHA or security check. */
export function hasCaptchaPurpose(text: string): boolean {
  return PURPOSE.test(text.slice(0, 1000));
}

export interface CaptchaPurposeInput {
  /** The CAPTCHA's text alternative (alt, aria-label, aria-labelledby or title), or for an image-selection check its legend, name and instructions. */
  text: string;
}

/**
 * Pure analysis for at/captcha-purpose-missing: the text alternative exists and says nothing
 * about a CAPTCHA or security check. An empty alternative is left to `static/image-alt` (axe
 * reports a missing alt as a `violation`).
 */
export function detectCaptchaPurposeMissing(input: CaptchaPurposeInput): boolean {
  const text = input.text.replace(/\s+/g, ' ').trim();
  return text !== '' && !hasCaptchaPurpose(text);
}
