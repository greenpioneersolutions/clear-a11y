import type { RuleMeta } from '@clear-a11y/core';
import { normalizeSpeech } from '../lib/speech.js';
import type { VoiceControl } from '../lib/types.js';

export const ambiguousNameRule: RuleMeta = {
  id: 'voice/ambiguous-name',
  engine: 'engine-voice',
  wcag: ['2.4.6'],
  tier: 'needs-review',
  title: 'Several buttons answer to the same spoken name',
  description:
    'Groups the visible buttons on a page by accessible name. When two or more share one ("Edit", "Delete", "Learn more"), a voice control user who says "click Edit" is shown numbers and has to work out which one is which; a screen reader user listing the buttons hears the same word several times. Whether the surrounding context is enough is a judgment call, so a person decides.',
  fix: 'Give each button a name that says what it acts on, and make the visible text say it too ("Edit home address"). Adding the difference only in aria-label helps screen reader users, but voice users still say the visible "Edit".',
};

/** Roles that can be ambiguous. Links are left to at/link-text-generic (2.4.4 allows context). */
const BUTTON_ROLES = new Set(['button', 'ToggleButton', 'PopUpButton']);

export interface AmbiguousGroup {
  /** The shared accessible name, as the first control spells it. */
  name: string;
  controls: VoiceControl[];
}

/**
 * Pure analysis for voice/ambiguous-name: visible buttons whose accessible names are the same
 * after normalization, in document order. Buttons that differ only in aria-label are not grouped:
 * saying the longer name reaches each of them.
 */
export function findAmbiguousGroups(controls: readonly VoiceControl[]): AmbiguousGroup[] {
  const groups = new Map<string, VoiceControl[]>();
  for (const c of controls) {
    if (!BUTTON_ROLES.has(c.role)) continue;
    const key = normalizeSpeech(c.name);
    if (key.replace(/\s/g, '').length < 2) continue;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()]
    .filter((g) => g.length >= 2)
    .map((g) => ({ name: g[0]!.name, controls: g }));
}
