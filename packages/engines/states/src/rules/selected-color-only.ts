import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  colorDifferences,
  lookKey,
  nonColorCues,
  type ColorChannel,
  type ItemStyle,
} from '../lib/color-cues.js';

export const selectedColorOnlyRule: RuleMeta = {
  id: 'states/selected-color-only',
  engine: 'engine-states',
  wcag: ['1.4.1'],
  tier: 'likely',
  title: 'Selected or current item shown by colour alone',
  description:
    'The selected tab, the current page in a menu, the current page number or a pressed toggle button looks different from the items next to it only by its colour: no underline, border, weight, icon or other shape, and no clear difference in lightness. People who cannot tell the colours apart cannot see which item is selected or where they are.',
  fix: 'Add a cue that is not colour to the selected or current item: an underline or a thick bottom or side border, bold text, an icon such as a tick, or a filled background that stands out from the page by 3:1 or more. Also expose the state with aria-current, aria-selected or aria-pressed.',
};

/** How the page marks the item as selected or current. */
export type SelectedMark = 'aria-selected' | 'aria-current' | 'aria-pressed' | 'class';

export interface SelectedColorOnlyInput {
  mark: SelectedMark;
  /** The look of the selected or current item. */
  selected: ItemStyle;
  /** The look of the items next to it that are not selected (same kind, same list). */
  peers: ItemStyle[];
}

export interface SelectedColorOnlyHit {
  tier: Tier;
  /** The colour-only parts of the look that differ from the closest peer. */
  channels: ColorChannel[];
  /** Highest contrast between the selected colours and the peer's (under 3). */
  ratio: number;
  /** The peers share one look. */
  peersAlike: boolean;
}

/**
 * Pure check for states/selected-color-only. The selected item is compared with each peer:
 *
 * - any cue that isn't colour (underline, border or outline that appears, shadow, weight, style,
 *   size, font, case, icon, ::before/::after marker, opacity) against a peer settles that peer;
 * - colours that differ by 3:1 or more in lightness also settle it: Understanding 1.4.1 counts that
 *   as an additional visual distinction;
 * - a peer that looks exactly the same means nothing visible marks the item, which isn't a colour
 *   question: no report.
 *
 * Reported when some peer differs only by colour under 3:1. `likely` when the page marks the item
 * with a class only (no ARIA state, so neither colour-blind nor screen reader users get it) and the
 * peers share one look; otherwise `needs-review`: the ARIA state shows the item is meant to stand
 * out, but whether the colour change is the cue people need (a "current section" highlight in a
 * table of contents, for example) is for a person to decide.
 */
export function detectSelectedColorOnly(
  input: SelectedColorOnlyInput,
): SelectedColorOnlyHit | undefined {
  if (input.peers.length === 0) return undefined;
  let worst: { channels: ColorChannel[]; ratio: number } | undefined;
  for (const peer of input.peers) {
    if (nonColorCues(input.selected, peer).length > 0) continue;
    const diffs = colorDifferences(input.selected, peer);
    if (diffs.length === 0) return undefined;
    const ratio = Math.max(...diffs.map((d) => d.ratio));
    if (ratio >= 3) continue;
    if (!worst || ratio < worst.ratio) worst = { channels: diffs.map((d) => d.channel), ratio };
  }
  if (!worst) return undefined;
  const peersAlike = new Set(input.peers.map(lookKey)).size === 1;
  return {
    tier: input.mark === 'class' && peersAlike ? 'likely' : 'needs-review',
    channels: worst.channels,
    ratio: worst.ratio,
    peersAlike,
  };
}
