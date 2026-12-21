import { stripTrailingShortcut } from '@clear-a11y/browser/page-helpers';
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
    'Simulates "click <visible label>" for every visible control the way voice control software resolves it (Dragon, Apple Voice Control, Windows Voice Access): against the accessible names of the controls on the page. Flags controls the words a sighted user reads do not reach, because the accessible name says something else. The command then does nothing, or activates a different control. For a field, the label read is its <label>, the text aria-labelledby points at, or text beside or above it that nothing connects to it; `needs-review` when that text, or a placeholder, may not be the label.',
  fix: 'Make the accessible name start with the visible label, or drop the aria-label so the visible text becomes the name. For a field, make the visible text its <label>. Example: a checkbox next to "Email me offers" gets <label for="offers">Email me offers</label>, not aria-label="Marketing consent".',
};

export interface NoMatchResult {
  /** The phrase a user would say ("Email me offers"). */
  phrase: string;
  /** The controls that phrase reaches instead (empty when it reaches nothing). */
  reaches: VoiceControl[];
}

/** Menu items show their keyboard shortcut after the command ("Rename  F2"). */
const MENU_ITEM_ROLES = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio']);

/**
 * Pure analysis for voice/no-match. A control is reachable when the words of any phrase a user
 * would say for its visible label (the whole label, or one of its lines; for a menu item, also
 * without its keyboard shortcut) are in its accessible name: voice software then activates it,
 * or offers it among numbered choices. Words are compared in the control's language, so labels
 * in scripts written without spaces (Japanese, Chinese, Thai) are found inside longer names.
 * `reaches` is what the command does instead. Controls without a speakable visible label (icons,
 * one-character symbols) or without an accessible name are left to other rules
 * (voice/no-visible-label, axe-core's name rules). For text near a field that nothing connects
 * to it, the field's other visible text (its placeholder) counts too: when the name holds that,
 * the nearby text is probably something else.
 */
export function detectNoMatch(
  control: VoiceControl,
  targets: readonly VoiceControl[],
): NoMatchResult | undefined {
  if (control.labelSource === 'none' || !normalizeSpeech(control.name)) return undefined;
  const options = { lang: control.lang, shortcuts: MENU_ITEM_ROLES.has(control.role) };
  const phrases = spokenPhrases(control.visibleLabel, options).filter(
    (p) => normalizeSpeech(p).replace(/\s/g, '').length >= 2,
  );
  if (phrases.length === 0) return undefined;
  const reached = (p: string) => matchKind(p, control.name, control.lang) !== undefined;
  if (phrases.some(reached)) return undefined;
  if (
    control.labelSource === 'nearby' &&
    (control.otherLabels ?? []).some((l) => spokenPhrases(l, options).some(reached))
  )
    return undefined;
  // For a menu item, people say the command without its shortcut ("Rename", not "Rename F2").
  const phrase = options.shortcuts ? stripTrailingShortcut(phrases[0]!) : phrases[0]!;
  return { phrase, reaches: resolveCommand(phrase, targets, control.lang).matches };
}

/**
 * The tier of a voice/no-match finding, by how sure we are which text is the label. `likely`
 * for a control's own text, its `<label>`, the text `aria-labelledby` points at, the only text in
 * its wrapper, and text near a field that clearly belongs to it. `needs-review` when a person has
 * to judge: text near a field when another text is about as close (or the nearest is not close),
 * and a placeholder, which is a hint inside the field more than a label ([Understanding
 * 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html)).
 */
export function noMatchTier(control: VoiceControl): 'likely' | 'needs-review' {
  if (control.labelSource === 'placeholder') return 'needs-review';
  if (control.labelSource === 'nearby' && control.labelAmbiguous !== false) return 'needs-review';
  return 'likely';
}
