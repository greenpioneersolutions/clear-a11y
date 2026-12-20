import type { RuleMeta } from '@clear-a11y/core';
import { hasReadableText, nameContainsLabel, normalizeName } from '../lib/normalize-name.js';

export const nameNotUpdatedRule: RuleMeta = {
  id: 'at/name-not-updated',
  engine: 'engine-at',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Name not updated when the label changes',
  description:
    'Pressing a button changes what it shows (the text goes from "Play" to "Pause", or the play icon becomes a pause icon) and pressing it again changes it back, but its accessible name stays the same and no state attribute changes. Screen reader and voice control users still get the old name, so they are told "Play" while the video is playing. This is the failure W3C describes as F20 ("not updating text alternatives when changes to non-text content occur").',
  fix: 'Update the accessible name together with the label: change `aria-label` (or the hidden text) in the same handler that swaps the text or icon, or drop `aria-label` and let the button take its name from its visible text. Or keep one fixed name ("Play") and expose the state with `aria-pressed` instead of swapping the label.',
};

/** What a button showed and exposed at one moment: before, after one press, after two. */
export interface NameStep {
  /** Accessible name. */
  name: string;
  /** Visible text. */
  text: string;
  /** Signature of its visible icons (images, SVG shapes, icon-font glyphs, CSS icons). */
  icon: string;
  /** Every state attribute it has, as one string. */
  state: string;
}

/** What changed while the name stayed the same. */
export interface StaleName {
  kind: 'text' | 'icon';
  /** The name it kept. */
  name: string;
  /** Visible text before and after the press ("" for an icon). */
  before: string;
  after: string;
}

/**
 * Pure analysis for at/name-not-updated (F20). The first press changes the visible text or icon
 * and the second press changes it back (a toggle, not a one-off "Copied!" confirmation), and the
 * accessible name stays the same while no state attribute (`aria-pressed`, `aria-expanded`, ...)
 * changes. For text, the name must have matched the old label and not match the new one (a name
 * that never matched the label is a label-in-name problem, 2.5.3). For an icon-only button, any
 * change of icon counts.
 */
export function detectStaleName(steps: readonly NameStep[]): StaleName | null {
  const [s0, s1, s2] = steps;
  if (!s0 || !s1 || !s2) return null;
  if (!s0.name.trim() || normalizeName(s1.name) !== normalizeName(s0.name)) return null;
  if (s1.state !== s0.state) return null;
  // The second press must undo the change: this is a toggle.
  if (normalizeName(s2.text) !== normalizeName(s0.text) || s2.icon !== s0.icon) return null;
  const t0 = normalizeName(s0.text);
  const t1 = normalizeName(s1.text);
  if (t0 && t1 && t0 !== t1 && hasReadableText(t1)) {
    if (!nameContainsLabel(s0.name, s0.text) || nameContainsLabel(s1.name, s1.text)) return null;
    return { kind: 'text', name: s0.name, before: s0.text.trim(), after: s1.text.trim() };
  }
  if (!t0 && !t1 && s0.icon && s1.icon && s0.icon !== s1.icon) {
    return { kind: 'icon', name: s0.name, before: '', after: '' };
  }
  return null;
}
