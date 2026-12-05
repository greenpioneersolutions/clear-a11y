import type { RuleMeta } from '@clear-a11y/core';
import { matchKind, normalizeSpeech, resolveCommand, spokenPhrases } from '../lib/speech.js';
import type { VoiceControl } from '../lib/types.js';

export const noMatchRule: RuleMeta = {
  id: 'voice/no-match',
  engine: 'engine-voice',
  wcag: ['2.5.3'],
  tier: 'likely',
  title: 'Spoken label does not reach the control',
  description:
    'Simulates "click <visible label>" for every visible control the way voice control software resolves it (Dragon, Apple Voice Control, Windows Voice Access): against the accessible names of the controls on the page. Flags controls the words a sighted user reads do not reach, because the accessible name says something else. The command then does nothing, or activates a different control.',
  fix: 'Make the accessible name start with the visible label, or drop the aria-label so the visible text becomes the name. For a field, make the visible text its <label>. Example: a checkbox next to "Email me offers" gets <label for="offers">Email me offers</label>, not aria-label="Marketing consent".',
};

export interface NoMatchResult {
  /** The phrase a user would say ("Email me offers"). */
  phrase: string;
  /** The controls that phrase reaches instead (empty when it reaches nothing). */
  reaches: VoiceControl[];
}

/**
 * Pure analysis for voice/no-match. A control is reachable when the words of any phrase a user
 * would say for its visible label (the whole label, or one of its lines) are in its accessible
 * name: voice software then activates it, or offers it among numbered choices. `reaches` is what
 * the command does instead. Controls without a speakable visible label (icons, one-character
 * symbols) or without an accessible name are left to other rules (voice/no-visible-label,
 * axe-core's name rules).
 */
export function detectNoMatch(
  control: VoiceControl,
  targets: readonly VoiceControl[],
): NoMatchResult | undefined {
  if (control.labelSource === 'none' || !normalizeSpeech(control.name)) return undefined;
  const phrases = spokenPhrases(control.visibleLabel).filter(
    (p) => normalizeSpeech(p).replace(/\s/g, '').length >= 2,
  );
  if (phrases.length === 0) return undefined;
  if (phrases.some((p) => matchKind(p, control.name) !== undefined)) return undefined;
  return { phrase: phrases[0]!, reaches: resolveCommand(phrases[0]!, targets).matches };
}
