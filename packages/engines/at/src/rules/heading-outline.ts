import type { RuleMeta } from '@clear-a11y/core';

export const headingOutlineRule: RuleMeta = {
  id: 'at/heading-outline',
  engine: 'engine-at',
  wcag: ['1.3.1', '2.4.6'],
  tier: 'needs-review',
  title: 'Heading navigation reveals a broken outline',
  description:
    'Screen reader users skim a page by jumping from heading to heading. The virtual screen reader does that and finds a heading announced with no text ("heading, level 2"), likely. Other problems in the outline are asked as one question per page: a heading more than one level deeper than the one before it (h2, then h4, 1.3.1), the same heading twice at one level in one section ("Details", "Details"), or a heading that is a generic word with a number ("Section 1"; 2.4.6). Template text ("Heading 2", "Lorem ipsum") is reported on each heading by at/template-text-left and only listed here. The question shows the outline with the start of each section.',
  fix: 'Give every heading text that names what its section is about, and use heading levels that follow the structure of the page: h1, then h2 for sections, h3 inside them. Style headings with CSS instead of picking a level for its size.',
};
