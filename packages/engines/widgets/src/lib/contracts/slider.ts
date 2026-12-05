import { evaluateSlider, type SliderStep } from '../../rules/slider-keyboard.js';
import type { Driver } from '../driver.js';
import type { Problem, Widget } from '../types.js';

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
    step: { valueNow: num('aria-valuenow'), look },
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
    for (const key of ['ArrowRight', 'ArrowUp', 'Home', 'End']) {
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
