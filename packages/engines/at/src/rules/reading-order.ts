import type { RuleMeta } from '@clear-a11y/core';

export const readingOrderRule: RuleMeta = {
  id: 'at/reading-order',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: 'Reading order differs from the visual order',
  description:
    'CSS (a reversed flex direction, the order property or explicit grid placement) shows a group of items in a different order than a screen reader reads them. A blind user hears the price before the product, or step 3 before step 1. Found with the virtual screen reader; a person decides whether the change of order changes the meaning.',
  fix: 'Put the content in the DOM in the order it should be read, and lay it out with CSS that keeps that order (no -reverse directions, order or grid placement that move items around).',
};
