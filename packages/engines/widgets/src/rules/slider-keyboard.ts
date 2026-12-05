import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const sliderKeyboardRule: RuleMeta = {
  id: 'widgets/slider-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Sliders work with the keyboard and expose their value',
  description:
    'Focuses custom sliders (role="slider") and presses the arrow keys, Home and End. A slider that is not in the Tab sequence, or whose value no key changes, can only be set with a mouse (2.1.1). A thumb that moves on screen while aria-valuenow stays the same tells screen reader users nothing (4.1.2). Home and End that do not go to the minimum and maximum are for review.',
  fix: 'Follow the ARIA Authoring Practices slider pattern: give the slider tabindex="0", change the value with Right/Up and Left/Down Arrow (Home and End for the minimum and maximum), and keep aria-valuenow (and aria-valuetext when the number alone is unclear) in sync. A native <input type="range"> does all of this for you.',
};

export interface SliderStep {
  key: string;
  valueNow: number | null;
  /** Inline style and class of the slider and its thumb: changes when the thumb moves. */
  look: string;
}

export interface SliderObservation {
  slider: string;
  /** The slider is in the Tab sequence. */
  tabbable: boolean;
  min: number | null;
  max: number | null;
  /** First entry is the state right after focusing; then ArrowRight, ArrowUp, Home, End. */
  nav: SliderStep[];
}

const base = { ruleId: sliderKeyboardRule.id };

/** Pure APG slider check. */
export function evaluateSlider(obs: SliderObservation): Problem[] {
  if (!obs.tabbable) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.9,
        selector: obs.slider,
        message:
          'The slider is not in the Tab sequence, so keyboard users cannot reach it or change its value.',
      },
    ];
  }
  const [start, ...rest] = obs.nav;
  if (!start || rest.length === 0) return [];
  const valueChanged = rest.some((s) => s.valueNow !== null && s.valueNow !== start.valueNow);
  const lookChanged = rest.some((s) => s.look !== start.look);
  if (!valueChanged && lookChanged) {
    return [
      {
        ...base,
        wcag: ['4.1.2'],
        tier: 'violation',
        confidence: 0.9,
        selector: obs.slider,
        message:
          'The arrow keys move the slider on screen, but aria-valuenow does not change, so screen readers announce the old value.',
        data: { valueNow: start.valueNow },
      },
    ];
  }
  if (!valueChanged) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.85,
        selector: obs.slider,
        message:
          'The slider can be focused, but Arrow keys, Home and End do not change its value, so it can only be set with a mouse.',
        data: { keys: rest.map((s) => s.key) },
      },
    ];
  }
  const home = rest.find((s) => s.key === 'Home');
  const end = rest.find((s) => s.key === 'End');
  const homeOk = obs.min === null || home?.valueNow === obs.min;
  const endOk = obs.max === null || end?.valueNow === obs.max;
  if (homeOk && endOk) return [];
  return [
    {
      ...base,
      wcag: ['2.1.1'],
      tier: 'needs-review',
      confidence: 0.5,
      selector: obs.slider,
      message: `The arrow keys work, but ${!homeOk ? `Home does not set the minimum (${obs.min})` : ''}${!homeOk && !endOk ? ' and ' : ''}${!endOk ? `End does not set the maximum (${obs.max})` : ''}, unlike the ARIA Authoring Practices slider pattern.`,
      question: 'Is it acceptable that Home and End do not jump to the ends of this slider?',
    },
  ];
}
