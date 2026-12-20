import type { RuleMeta } from '@clear-a11y/core';
import { namesContentSkip } from './skip-phrases.js';

export const skipLinkBrokenRule: RuleMeta = {
  id: 'keyboard/skip-link-broken',
  engine: 'engine-keyboard',
  wcag: ['2.4.1'],
  tier: 'violation',
  title: 'Skip link is broken',
  description:
    'The "skip to content" link points at an element that does not exist, or activating it does not move the keyboard focus point past the repeated content. Keyboard users still have to Tab through every navigation link.',
  fix: 'Point the link at an element that exists: `<a href="#main">Skip to content</a>` and `<main id="main" tabindex="-1">`.',
};

const SKIP_TEXT = /\b(skip|jump|bypass)\b|\bgo to (the )?(main )?content\b|^main content$/i;

/**
 * True when an in-page link looks like a skip link: its name talks about skipping to content, in
 * English or with a phrase from skip-phrases.ts ("Aller au contenu", "Zum Inhalt springen").
 */
export function isSkipLinkCandidate(name: string, href: string | null): boolean {
  if (!href || !href.startsWith('#') || href.length < 2) return false;
  return SKIP_TEXT.test(name.trim().slice(0, 200)) || namesContentSkip(name);
}

const SKIP_BUTTON_TEXT =
  /\b(skip|jump)\s+(to|past|over)\b|\bbypass\b|\bgo to (the )?(main )?content\b|^main content$/i;

/**
 * True when a button looks like a skip control ("Skip to main content" scripted with
 * `location.assign('#main')` or `focus()`). Stricter than for links, because buttons named
 * "Skip this step" or "Skip intro" do something else, and the engine presses them.
 */
export function isSkipButtonCandidate(name: string): boolean {
  return SKIP_BUTTON_TEXT.test(name.trim().slice(0, 200)) || namesContentSkip(name);
}

/** The fragment id a skip link points at (`#main%20content` → `main content`). */
export function skipTargetId(href: string): string {
  const raw = href.replace(/^#/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export interface SkipLinkInput {
  targetExists: boolean;
  /**
   * After activating the link and pressing Tab, focus landed inside or after the target.
   * `undefined` when it could not be measured.
   */
  landedAfterTarget?: boolean;
}

/** Pure analysis for keyboard/skip-link-broken. */
export function detectSkipLinkBroken(input: SkipLinkInput): boolean {
  return !input.targetExists || input.landedAfterTarget === false;
}
