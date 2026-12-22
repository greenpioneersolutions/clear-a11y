import type { RuleMeta } from '@clear-a11y/core';

export const readingOrderRule: RuleMeta = {
  id: 'at/reading-order',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: 'Reading order differs from the visual order',
  description:
    'CSS (a reversed flex direction, the order property, explicit grid placement, floats, absolute or offset positioning, or a translation) shows a group of items in a different order than a screen reader reads them. A blind user hears the price before the product, or step 3 before step 1. Found with the virtual screen reader, by comparing the spoken order with where the items are on screen, and from the DOM for columns built from floats one row at a time, where a headline is read before the headline of the next column instead of its own story (F1). Numbered items read out of sequence are likely. Buttons, links and labelled form fields moved on their own are left to the keyboard focus order check, because each says what it is wherever it is read. Otherwise a person decides whether the change of order changes the meaning, and the question names a sentence the order splits or a hint read next to the wrong field.',
  fix: 'Put the content in the DOM in the order it should be read, and lay it out with CSS that keeps that order (no -reverse directions, order, grid placement, right floats or positioning that move items around).',
};
