import type { RuleMeta } from '@clear-a11y/core';

export const headingOutlineRule: RuleMeta = {
  id: 'at/heading-outline',
  engine: 'engine-at',
  wcag: ['1.3.1', '2.4.6'],
  tier: 'needs-review',
  title: 'Heading navigation reveals a broken outline',
  description:
    'Screen reader users skim a page by jumping from heading to heading. The virtual screen reader does that and finds a heading announced with no text ("heading, level 2"), likely, or a heading more than one level deeper than the one before it (h2, then h4), for review: the outline suggests a section that is not there.',
  fix: 'Give every heading visible text, and use heading levels that follow the structure of the page: h1, then h2 for sections, h3 inside them. Style headings with CSS instead of picking a level for its size.',
};
