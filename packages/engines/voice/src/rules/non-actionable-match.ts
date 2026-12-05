import type { RuleMeta } from '@clear-a11y/core';
import { isActionableRole, isSpeakable, normalizeSpeech } from '../lib/speech.js';
import type { ClickableInfo } from '../lib/types.js';

export const nonActionableMatchRule: RuleMeta = {
  id: 'voice/non-actionable-match',
  engine: 'engine-voice',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Spoken label reaches something that cannot be activated',
  description:
    'Finds elements that look and act like controls (a click handler, or a pointer cursor and a Tab stop) and show text, but that the accessibility tree exposes as plain text. A voice control user says "click Subscribe", and voice software, which only acts on controls, finds nothing to activate. This includes handlers attached higher up the page, as React and other frameworks do, which rules that read the element\'s own listeners miss.',
  fix: 'Use a native <button> (or <a href> for navigation). If you must keep the element, add role="button", tabindex="0" and Enter/Space handlers.',
};

export type ClickableKind = 'non-actionable-match' | 'hidden-from-numbers';

/**
 * Pure analysis shared by voice/non-actionable-match and voice/hidden-from-numbers. An element
 * acts like a control when it has a click handler of its own, or both a Tab stop and a pointer
 * cursor (a delegated handler). When the tree doesn't expose it as a control, voice software
 * can't act on it: with text, saying the text reaches plain text (non-actionable-match); without
 * text, show numbers skips it and there is nothing to say (hidden-from-numbers).
 */
export function classifyClickable(c: ClickableInfo): ClickableKind | undefined {
  if (!c.ignored && isActionableRole(c.axRole)) return undefined;
  const actsLikeControl = c.ownListener || c.onclick || (c.focusable && c.pointer);
  if (!actsLikeControl) return undefined;
  const text = normalizeSpeech(c.visibleText);
  return isSpeakable(text) && text.replace(/\s/g, '').length >= 2
    ? 'non-actionable-match'
    : 'hidden-from-numbers';
}
