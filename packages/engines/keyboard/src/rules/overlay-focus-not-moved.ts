import type { RuleMeta } from '@clear-a11y/core';

export const overlayFocusNotMovedRule: RuleMeta = {
  id: 'keyboard/overlay-focus-not-moved',
  engine: 'engine-keyboard',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Focus not moved into the opened dialog',
  description:
    'Opening this dialog leaves keyboard focus behind it on the page. Keyboard users have to Tab through the rest of the page to reach the dialog, and screen reader users may not know it opened.',
  fix: 'When the dialog opens, move focus into it: to the first control, or to the dialog itself with `tabindex="-1"`. Native `<dialog>` opened with `showModal()` does this for you.',
};

// The check is a trace monitor: `focusMovedIn` in ../lib/monitors/focus-moved-in.ts (#196).
