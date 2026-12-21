import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const sliderKeyboardRule: RuleMeta = {
  id: 'widgets/slider-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Sliders work with the keyboard and expose their value',
  description:
    'Focuses custom sliders (role="slider") and presses the arrow keys, Home and End. A slider that is not in the Tab sequence, or whose value no key changes, can only be set with a mouse (2.1.1). A thumb that moves on screen while aria-valuenow stays the same tells screen reader users nothing (4.1.2), and so does an aria-valuetext that keeps the same words while aria-valuenow goes from the minimum to the maximum. Home and End that do not go to the minimum and maximum are for review.',
  fix: 'Follow the ARIA Authoring Practices slider pattern: give the slider tabindex="0", change the value with Right/Up and Left/Down Arrow (Home and End for the minimum and maximum), and keep aria-valuenow (and aria-valuetext when the number alone is unclear) in sync. A native <input type="range"> does all of this for you.',
};

export interface SliderStep {
  key: string;
  valueNow: number | null;
  /** Inline style and class of the slider and its thumb: changes when the thumb moves. */
  look: string;
  /** aria-valuetext, or null when the slider has none. */
  valueText?: string | null;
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
  const out: Problem[] = [];
  const stuck = stuckValueText(obs);
  if (stuck !== null) {
    out.push({
      ...base,
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.85,
      selector: obs.slider,
      message: `aria-valuenow goes from ${obs.min} to ${obs.max}, but aria-valuetext stays "${stuck.slice(0, MAX_TEXT)}", so screen readers, which read aria-valuetext instead of the number, announce the same value at every position.`,
      data: { valueText: stuck.slice(0, MAX_TEXT) },
    });
  }
  const home = rest.find((s) => s.key === 'Home');
  const end = rest.find((s) => s.key === 'End');
  const homeOk = obs.min === null || home?.valueNow === obs.min;
  const endOk = obs.max === null || end?.valueNow === obs.max;
  if (homeOk && endOk) return out;
  out.push({
    ...base,
    wcag: ['2.1.1'],
    tier: 'needs-review',
    confidence: 0.5,
    selector: obs.slider,
    message: `The arrow keys work, but ${!homeOk ? `Home does not set the minimum (${obs.min})` : ''}${!homeOk && !endOk ? ' and ' : ''}${!endOk ? `End does not set the maximum (${obs.max})` : ''}, unlike the ARIA Authoring Practices slider pattern.`,
    question: 'Is it acceptable that Home and End do not jump to the ends of this slider?',
  });
  return out;
}

/** Longest aria-valuetext quoted in a message. */
const MAX_TEXT = 80;

/**
 * Pure: the aria-valuetext that never changed while aria-valuenow reached both its minimum and
 * its maximum (and at least three different values), or null. Screen readers read aria-valuetext
 * in place of aria-valuenow, so the same words at both ends mean the value is never exposed. Text
 * that groups values into bands ("Low", "Medium", "High") still differs between the two ends.
 */
export function stuckValueText(obs: SliderObservation): string | null {
  if (obs.min === null || obs.max === null || obs.min === obs.max || obs.nav.length < 3)
    return null;
  const texts = obs.nav.map((s) => s.valueText?.trim() ?? null);
  const first = texts[0];
  if (first === null || first === undefined || first === '') return null;
  if (texts.some((t) => t !== first)) return null;
  const values = new Set(obs.nav.map((s) => s.valueNow).filter((v): v is number => v !== null));
  if (values.size < 3 || !values.has(obs.min) || !values.has(obs.max)) return null;
  return first;
}
