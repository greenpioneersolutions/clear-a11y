import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const radioGroupKeyboardRule: RuleMeta = {
  id: 'widgets/radio-group-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Radio groups work with the keyboard and expose the checked option',
  description:
    'Focuses custom radio groups (role="radiogroup" with role="radio" options) and presses the arrow keys and Space. A group with no radio in the Tab sequence, or with one Tab stop whose arrow keys do nothing, leaves the other options unreachable (2.1.1). An option that looks checked while aria-checked does not change is invisible to screen reader users (4.1.2). Tab-only groups are for review.',
  fix: 'Follow the ARIA Authoring Practices radio group pattern: one Tab stop (the checked radio, or the first), Arrow keys move focus to the next or previous radio and check it, Space checks the focused radio, and aria-checked always matches what is shown. Native <input type="radio"> elements with the same name do all of this for you.',
};

export interface RadioStep {
  key: string;
  focused: string | null;
  /** Radios with aria-checked="true". */
  checked: string[];
  look: string;
}

export interface RadioGroupObservation {
  group: string;
  radios: number;
  /** Radios in the Tab sequence. */
  tabbableRadios: number;
  /** First entry is the state right after focusing; then ArrowDown, ArrowDown, Space. */
  nav: RadioStep[];
}

const base = { ruleId: radioGroupKeyboardRule.id };

/** Pure APG radio group check. */
export function evaluateRadioGroup(obs: RadioGroupObservation): Problem[] {
  if (obs.radios < 2) return [];
  if (obs.tabbableRadios === 0) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.9,
        selector: obs.group,
        message:
          'No radio in the group is in the Tab sequence, so keyboard users cannot reach these options.',
      },
    ];
  }
  const [start, ...rest] = obs.nav;
  if (!start || rest.length === 0) return [];
  const moved = rest.some((s) => s.focused !== null && s.focused !== start.focused);
  const checkedChanged = rest.some((s) => s.checked.join() !== start.checked.join());
  const lookChanged = rest.some((s) => s.look !== start.look);
  if (!checkedChanged && lookChanged) {
    return [
      {
        ...base,
        wcag: ['4.1.2'],
        tier: 'violation',
        confidence: 0.85,
        selector: obs.group,
        message:
          'The keyboard changes which option looks checked, but aria-checked stays the same, so screen readers announce the wrong choice.',
      },
    ];
  }
  if (moved || checkedChanged) return [];
  if (obs.tabbableRadios === obs.radios) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'needs-review',
        confidence: 0.5,
        selector: obs.group,
        message:
          'Every radio is a separate Tab stop and the arrow keys do nothing, unlike the ARIA Authoring Practices radio group pattern.',
        question: 'Is it acceptable that this radio group is navigated with Tab only?',
      },
    ];
  }
  return [
    {
      ...base,
      wcag: ['2.1.1'],
      tier: 'violation',
      confidence: 0.85,
      selector: obs.group,
      message: `Only ${obs.tabbableRadios} of ${obs.radios} radios can be reached with Tab, and the arrow keys and Space do nothing, so keyboard users cannot choose the other options.`,
    },
  ];
}
