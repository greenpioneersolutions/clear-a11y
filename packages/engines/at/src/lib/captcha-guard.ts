/**
 * Keeps engine-at's probes away from CAPTCHAs (#232): nothing in a CAPTCHA, or in a form that
 * holds one, is ever clicked, focused and keyed, typed into, pasted into, changed or submitted.
 *
 * A control counts as near a CAPTCHA when it is inside an element the CAPTCHA hint selector
 * matches, when its form holds such an element, or when it or a text field of its form is labelled
 * with a CAPTCHA question ("What is 3 + 4?"), which only the Node-side check can recognise.
 */
import type { Page } from '@clear-a11y/browser';
import { CAPTCHA_HINT_SELECTOR, isCaptchaQuestion } from '@clear-a11y/core';

/** Where one probe target sits, read in the page. */
export interface CaptchaPlace {
  /** The selector matched nothing, or it matched an element in or near a CAPTCHA hint. */
  near: boolean;
  /** Labels of the target (when it is a text field) and of the text fields in its form. */
  questions: string[];
}

/** Pure: true when a probe must leave the target alone. */
export function isNearCaptcha(place: CaptchaPlace | undefined): boolean {
  if (!place) return true;
  return place.near || place.questions.some((q) => isCaptchaQuestion(q));
}

/**
 * Runs in the page (self-contained): for each selector, whether it is in or near a CAPTCHA hint,
 * and the labels of the text fields a CAPTCHA question could be on.
 */
export function readCaptchaPlaces(args: { selectors: string[]; captcha: string }): CaptchaPlace[] {
  const TEXT = new Set(['', 'text', 'number', 'tel', 'search', 'email', 'url', 'password']);
  const isTextField = (el: Element): boolean =>
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && TEXT.has((el.getAttribute('type') ?? '').toLowerCase()));
  const labelOf = (el: Element): string => {
    const field = el as HTMLInputElement;
    const labelledby = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    const labels = Array.from(field.labels ?? [])
      .map((l) => l.textContent ?? '')
      .join(' ');
    return [labelledby, el.getAttribute('aria-label') ?? '', labels, field.placeholder ?? '']
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  };
  return args.selectors.map((selector) => {
    let el: Element | null = null;
    try {
      el = document.querySelector(selector);
    } catch {
      el = null;
    }
    if (!el) return { near: true, questions: [] };
    let near = true;
    try {
      const form = el.closest('form') ?? (el as HTMLInputElement).form ?? null;
      near = !!el.closest(args.captcha) || !!form?.querySelector(args.captcha);
      const fields = form ? Array.from(form.querySelectorAll('input, textarea')).slice(0, 30) : [];
      if (isTextField(el) && !fields.includes(el)) fields.push(el);
      return { near, questions: fields.filter(isTextField).map(labelOf).filter(Boolean) };
    } catch {
      return { near: true, questions: [] };
    }
  });
}

/**
 * The items whose target (`selectorOf`) is not in or near a CAPTCHA. When the page can't be read,
 * nothing is kept: a probe that can't tell stays away.
 */
export async function keepAwayFromCaptcha<T>(
  page: Page,
  items: readonly T[],
  selectorOf: (item: T) => string | undefined,
): Promise<T[]> {
  if (items.length === 0) return [];
  const selectors = items.map((item) => selectorOf(item) ?? '');
  const places = await page
    .evaluate(readCaptchaPlaces, { selectors, captcha: CAPTCHA_HINT_SELECTOR })
    .catch(() => null);
  if (!places) return [];
  return items.filter((_item, i) => !isNearCaptcha(places[i]));
}
