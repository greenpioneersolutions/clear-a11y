import type { RuleMeta } from '@clear-a11y/core';

export const landmarkNavigationRule: RuleMeta = {
  id: 'at/landmark-navigation',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Landmarks a screen reader user cannot tell apart',
  description:
    'Screen reader users jump between landmarks (banner, navigation, main...) to find their way around. The virtual screen reader finds two or more landmarks of the same kind announced with the same name, or none ("navigation", "navigation"), so a user cannot tell which one is which.',
  fix: 'Give each repeated landmark a name that says what it is, with aria-label or aria-labelledby: <nav aria-label="Main">, <nav aria-label="Footer">. Use banner, main and contentinfo once per page.',
};
