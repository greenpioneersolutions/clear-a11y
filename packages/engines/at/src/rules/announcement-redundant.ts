import type { RuleMeta } from '@clear-a11y/core';

export const announcementRedundantRule: RuleMeta = {
  id: 'at/announcement-redundant',
  engine: 'engine-at',
  wcag: ['1.1.1', '2.4.4'],
  tier: 'needs-review',
  title: 'Screen readers say the same thing twice, or at length',
  description:
    'The virtual screen reader hears a link or button whose name is the same words twice ("link, Cart Cart": an icon whose alt text repeats the text next to it), an image whose alt text is repeated by the text right after it, or a link or button name longer than 25 words (a whole card used as one link). Each repeat costs a screen reader user time on every visit.',
  fix: 'Give an image that sits next to the same words empty alt text (alt=""), so it is read once. For a card, link only its title and keep the rest of the card as plain text.',
};
