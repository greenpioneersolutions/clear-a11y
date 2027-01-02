import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const captchaNoAlternativeRule: RuleMeta = {
  id: 'at/captcha-no-alternative',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'likely',
  title: 'CAPTCHA image has no audio or other alternative',
  description:
    "A home-grown CAPTCHA image (or image-selection check) has no audio version next to it and no other way past it: no `<audio>`, no control named audio, listen, hear or play, and no \"can't see the image?\" link or contact option in its form. WCAG 1.1.1 asks for another form of the CAPTCHA that uses a different sense. Blind and low-vision users can't solve an image they can't see, so they can't send the form at all.",
  fix: 'Offer a CAPTCHA that uses another sense (an audio version) next to the image, and a way to reach a person ("Can\'t see the image? Contact us"). Better still, use a check that needs no puzzle, such as a honeypot field or server-side rate limits.',
};

/** Names of controls that offer an audio version of the challenge. */
export const CAPTCHA_AUDIO_PHRASES: readonly string[] = [
  'audio',
  'listen',
  'hear',
  'play',
  'sound',
  'spoken',
  'speak',
];

/** Names of links and buttons that offer another way past the challenge. */
export const CAPTCHA_OTHER_ROUTE_PHRASES: readonly string[] = [
  'can t see',
  'cannot see',
  'can not see',
  'can t read',
  'cannot read',
  'trouble reading',
  'trouble seeing',
  'another way',
  'other way',
  'other ways',
  'contact us',
  'call us',
  'email us',
  'phone us',
  'get help',
  'accessibility help',
  'accessible version',
  'text version',
];

const AUDIO = phraseMatcher(CAPTCHA_AUDIO_PHRASES);
const OTHER_ROUTE = phraseMatcher(CAPTCHA_OTHER_ROUTE_PHRASES);

export interface CaptchaAlternativeInput {
  /** An `<audio>` element sits in the challenge's form or container. */
  audioElement: boolean;
  /** Names of the buttons and links in the challenge's form or container (capped by the caller). */
  controls: readonly string[];
}

/**
 * Pure: the alternatives found next to a CAPTCHA, as short labels for the evidence: `audio
 * element`, `audio control: "Play audio challenge"`, `other route: "Can't see the image?"`. Empty
 * when there is none.
 */
export function captchaAlternatives(input: CaptchaAlternativeInput): string[] {
  const found: string[] = [];
  if (input.audioElement) found.push('audio element');
  for (const raw of input.controls.slice(0, 100)) {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) continue;
    if (AUDIO.test(name)) found.push(`audio control: "${name}"`);
    else if (OTHER_ROUTE.test(name)) found.push(`other route: "${name}"`);
  }
  return found;
}

/**
 * Pure analysis for at/captcha-no-alternative: no audio version and no other route next to the
 * challenge. `likely`, because the alternative might sit elsewhere on the site.
 */
export function detectCaptchaNoAlternative(input: CaptchaAlternativeInput): boolean {
  return captchaAlternatives(input).length === 0;
}
