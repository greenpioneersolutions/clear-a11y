import type { RuleMeta } from '@clear-a11y/core';

export const hiddenFromNumbersRule: RuleMeta = {
  id: 'voice/hidden-from-numbers',
  engine: 'engine-voice',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Clickable element missing from the show-numbers overlay',
  description:
    'Finds icon-like elements that act like controls (a click handler, or a pointer cursor and a Tab stop) but have no text and are not exposed as controls in the accessibility tree. "Show numbers" in Voice Control, Voice Access and Dragon numbers the controls the tree exposes, so this one gets no number, and with no text there is nothing to say either. The user is left with a mouse grid. The check itself is classifyClickable in non-actionable-match.ts.',
  fix: 'Use a native <button> with an accessible name (aria-label, or visible text next to the icon). If you must keep the element, add role="button", an accessible name, tabindex="0" and Enter/Space handlers.',
};
