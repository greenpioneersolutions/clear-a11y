import {
  evaluateRadioGroup,
  radioGroupKeyboardRule,
  type RadioStep,
} from '../../rules/radio-group-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Keys pressed on the radio group's Tab stop, in order. */
export const RADIO_GROUP_KEYS = ['ArrowDown', 'ArrowDown', 'Space'] as const;

interface RadioRead {
  radios: number;
  tabbableRadios: number;
  /** What Tab lands on: the checked tabbable radio, else the first tabbable one. */
  target: string | null;
  step: Omit<RadioStep, 'key'>;
}

/** Runs in the page. */
function readRadioGroup(selector: string): RadioRead | null {
  const h = window.__clearA11y!;
  const group = document.querySelector(selector);
  if (!group) return null;
  const radios = Array.from(group.querySelectorAll('[role~="radio"]')).filter(
    (r) =>
      r.closest('[role~="radiogroup"]') === group &&
      h.isVisible(r) &&
      r.getAttribute('aria-disabled') !== 'true',
  ) as HTMLElement[];
  const tabbable = radios.filter((r) => r.tabIndex >= 0);
  const checked = radios.filter((r) => r.getAttribute('aria-checked') === 'true');
  const target = tabbable.find((r) => checked.includes(r)) ?? tabbable[0] ?? null;
  const focused = document.activeElement as HTMLElement | null;
  return {
    radios: radios.length,
    tabbableRadios: tabbable.length,
    target: target ? h.selector(target) : null,
    step: {
      focused: focused && radios.includes(focused) ? h.selector(focused) : null,
      checked: checked.map((r) => h.selector(r)),
      look: radios
        .map((r) => `${r.getAttribute('class') ?? ''}|${r.getAttribute('style') ?? ''}`)
        .join(';'),
    },
  };
}

/** APG radio group: focus the Tab stop, press Down Arrow twice and Space. */
export async function runRadioGroup(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const initial = await drv.evaluate(readRadioGroup, widget.selector);
  if (!initial) return [];
  const nav: RadioStep[] = [];
  if (initial.target) {
    await drv.focus(initial.target);
    nav.push({ key: 'start', ...(await drv.evaluate(readRadioGroup, widget.selector))!.step });
    for (const key of RADIO_GROUP_KEYS) {
      await drv.press(key);
      const r = await drv.evaluate(readRadioGroup, widget.selector);
      if (r) nav.push({ key, ...r.step });
    }
  }
  return evaluateRadioGroup({
    group: widget.selector,
    radios: initial.radios,
    tabbableRadios: initial.tabbableRadios,
    nav,
  });
}

export const RADIO_GROUP_CONTRACT: KeyboardContract = {
  kind: 'radiogroup',
  title: 'Radio group',
  roles: ['radiogroup', 'radio'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/radio/',
  ruleIds: [radioGroupKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Tab reaches the group: the checked radio, or the first radio when none is checked. A group with no radio in the Tab sequence is a violation.',
    },
    {
      keys: [...new Set(RADIO_GROUP_KEYS)],
      expect:
        'The arrow keys move focus (and usually the checked state) to the next radio, and Space checks the focused one; aria-checked follows what is shown. Radios that are each a Tab stop with no arrow keys are reported for review.',
    },
  ],
};
