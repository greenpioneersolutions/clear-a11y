import type { RuleMeta } from '@clear-a11y/core';

export const announcementOrderRule: RuleMeta = {
  id: 'at/announcement-order',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'likely',
  title: "A control's name is read in a different order than it is shown",
  description:
    'A button or link builds its accessible name from several visible pieces, through aria-labelledby or through text that CSS reorders inside it, and the screen reader announces the pieces in a different order than they appear: the button shows "Lamp, Qty 2" and is announced "Qty 2 Lamp". Screen reader users hear a different label than sighted users read, and voice control users who say the words in the order they see them may not match.',
  fix: 'List aria-labelledby ids in the order the pieces appear on screen, or put the text in the DOM in visual order instead of reordering it with CSS.',
};
