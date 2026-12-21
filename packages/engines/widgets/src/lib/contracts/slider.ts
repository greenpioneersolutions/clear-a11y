import {
  evaluateSlider,
  sliderKeyboardRule,
  type SliderStep,
} from '../../rules/slider-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Keys pressed on a focused slider, in order. */
export const SLIDER_KEYS = ['ArrowRight', 'ArrowUp', 'Home', 'End'] as const;

interface SliderRead {
  tabbable: boolean;
  min: number | null;
  max: number | null;
  step: Omit<SliderStep, 'key'>;
}

/** Runs in the page. */
function readSlider(selector: string): SliderRead | null {
  const h = window.__clearA11y!;
  const el = document.querySelector(selector) as HTMLElement | null;
  if (!el) return null;
  const num = (attr: string) => {
    const v = el.getAttribute(attr);
    return v === null || v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v);
  };
  const look = [el, ...Array.from(el.querySelectorAll('*'))]
    .slice(0, 6)
    .map((n) => {
      const r = n.getBoundingClientRect();
      return `${n.getAttribute('class') ?? ''}|${n.getAttribute('style') ?? ''}|${Math.round(r.x)},${Math.round(r.width)}`;
    })
    .join(';');
  return {
    tabbable: el.tabIndex >= 0 && h.isVisible(el),
    min: num('aria-valuemin'),
    max: num('aria-valuemax'),
    step: { valueNow: num('aria-valuenow'), look, valueText: el.getAttribute('aria-valuetext') },
  };
}

/** APG slider: focus it, press Right, Up, Home and End, check the value follows. */
export async function runSlider(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const initial = await drv.evaluate(readSlider, widget.selector);
  if (!initial) return [];
  const nav: SliderStep[] = [];
  if (initial.tabbable) {
    await drv.focus(widget.selector);
    nav.push({ key: 'start', ...(await drv.evaluate(readSlider, widget.selector))!.step });
    for (const key of SLIDER_KEYS) {
      await drv.press(key);
      const r = await drv.evaluate(readSlider, widget.selector);
      if (r) nav.push({ key, ...r.step });
    }
  }
  return evaluateSlider({
    slider: widget.selector,
    tabbable: initial.tabbable,
    min: initial.min,
    max: initial.max,
    nav,
  });
}

export const SLIDER_CONTRACT: KeyboardContract = {
  kind: 'slider',
  title: 'Slider',
  roles: ['slider'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/slider/',
  ruleIds: [sliderKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Tab reaches the slider. Only custom sliders (role="slider") are tested; the browser handles <input type="range">.',
    },
    {
      keys: [...SLIDER_KEYS],
      expect:
        'Right and Up Arrow change the value, and aria-valuenow follows what is shown. Home and End go to aria-valuemin and aria-valuemax. A slider no key moves, whose aria-valuenow stays the same while it moves on screen, or whose aria-valuetext keeps the same words from the minimum to the maximum, is a violation; missing Home and End is reported for review.',
    },
  ],
};
