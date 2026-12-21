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
    'Groups the visible buttons on a page, and the links that share their names, by accessible name. When two or more share one ("Edit", "Delete", "Learn more"), a voice control user who says "click Edit" is shown numbers and has to work out which one is which; a screen reader user listing the buttons hears the same word several times. When only one of them is a button and the rest are links, voice software that takes the control type with the name ("click Edit button") can tell them apart, so the finding has lower confidence. Whether the surrounding context is enough is a judgment call, so a person decides.',
  fix: 'Give each button a name that says what it acts on, and make the visible text say it too ("Edit home address"). Adding the difference only in aria-label helps screen reader users, but voice users still say the visible "Edit".',
};

/**
 * The control type a voice user can say after a name ("click Edit button", "click Edit link"),
 * keyed by accessibility-tree role. Toggle and pop-up buttons are buttons to the user: their role
 * differs in the tree, not on screen. Links are grouped only with buttons; a group of links alone
 * is at/link-text-generic's job (2.4.4 lets the surrounding sentence tell links apart).
 */
const SPOKEN_ROLE: ReadonlyMap<string, 'button' | 'link'> = new Map([
  ['button', 'button'],
  ['ToggleButton', 'button'],
  ['PopUpButton', 'button'],
  ['link', 'link'],
]);

/** The control type a voice user would say for this role, or undefined when the rule skips it. */
export const spokenRoleOf = (role: string): 'button' | 'link' | undefined => SPOKEN_ROLE.get(role);

export interface AmbiguousGroup {
  /** The shared accessible name, as the first control spells it. */
  name: string;
  /** Every control that answers to the name, in document order (buttons and links). */
  controls: VoiceControl[];
  /** The first button of the group: the finding's target. */
  first: VoiceControl;
  /**
   * Two or more buttons share the name, so adding the control type ("click Edit button") still
   * leaves numbered choices. False when the group is one button and links: saying the type
   * tells them apart in voice software that accepts it.
   */
  sameRoleRepeats: boolean;
}

/**
 * Pure analysis for voice/ambiguous-name: visible buttons, and links, whose accessible names are
 * the same after normalization, in document order. A group needs at least one button and two
 * controls. Controls that differ only in aria-label are not grouped: saying the longer name
 * reaches each of them.
 */
export function findAmbiguousGroups(controls: readonly VoiceControl[]): AmbiguousGroup[] {
  const groups = new Map<string, VoiceControl[]>();
  for (const c of controls) {
    if (!spokenRoleOf(c.role)) continue;
    const key = normalizeSpeech(c.name);
    if (key.replace(/\s/g, '').length < 2) continue;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const out: AmbiguousGroup[] = [];
  for (const g of groups.values()) {
    const buttons = g.filter((c) => spokenRoleOf(c.role) === 'button');
    if (g.length < 2 || buttons.length === 0) continue;
    out.push({
      name: g[0]!.name,
      controls: g,
      first: buttons[0]!,
      sameRoleRepeats: buttons.length >= 2,
    });
  }
  return out;
}
