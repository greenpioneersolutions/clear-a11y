/**
 * Functions that run inside the page via `page.evaluate`, for states/vanishing-label and
 * states/format-cue-missing. Each one must be self-contained: no imports and no references to
 * module scope. They expect `ensureHelpers(page)` to have run.
 */
import type { PageHelpers } from '@clear-a11y/browser';
import type { LabelReading, LabelText } from '../rules/vanishing-label.js';

/** A text field the engine types into (states/vanishing-label). */
export interface TypingField {
  selector: string;
  /** `input` type, or `textarea`. */
  type: string;
  /** Approximate name, for the message. */
  name: string;
  /** Named by a <label> (even a hidden one), aria-label or aria-labelledby, not only its placeholder. */
  otherName: boolean;
}

/** What a field showed before input: its visible label and hint text, and its placeholder. */
export interface FieldInstructions {
  selector: string;
  /** Visible text of its labels and of the elements aria-labelledby names. */
  label: string;
  /** Visible text of the elements aria-describedby and aria-errormessage name. */
  described: string;
  /** Visible text in the field's own group (its container that holds no other field). */
  nearby: string;
  placeholder: string;
  type: string;
  autocomplete: string;
  /** The id and name attributes, joined. */
  idName: string;
}

/**
 * Empty, enabled, editable text fields that are visible, in document order. Fields in or near a
 * CAPTCHA (`captcha`, a selector list from `captchaGuard`) are left out (#232).
 */
export function collectTypingFields(args: { max: number; captcha: string }): TypingField[] {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  // #232: never type into a CAPTCHA, or into any field of a form that holds one.
  const nearCaptcha = (el: Element): boolean => {
    try {
      return !!el.closest(args.captcha) || !!el.closest('form')?.querySelector(args.captcha);
    } catch {
      return true;
    }
  };
  const types = new Set(['', 'text', 'search', 'email', 'tel', 'url', 'password', 'number']);
  const out: TypingField[] = [];
  const all = document.querySelectorAll('input, textarea');
  for (let i = 0; i < all.length && out.length < args.max; i++) {
    const el = all[i] as HTMLInputElement | HTMLTextAreaElement;
    const type = el instanceof HTMLTextAreaElement ? 'textarea' : el.type.toLowerCase();
    if (type !== 'textarea' && !types.has(type)) continue;
    if (
      el.disabled ||
      el.readOnly ||
      el.value !== '' ||
      el.closest('[inert], [aria-hidden="true"]') ||
      nearCaptcha(el)
    )
      continue;
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    const labelledby = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    const ariaLabel = (el.getAttribute('aria-label') ?? '').trim();
    const labels = Array.from(el.labels ?? []);
    const labelText = labels
      .map((l) => l.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    out.push({
      selector: H.selector(el),
      type,
      name: (labelledby || ariaLabel || labelText || el.placeholder || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
      otherName: labels.length > 0 || ariaLabel !== '' || labelledby !== '',
    });
  }
  return out;
}

/**
 * The visible text that may say what the field is for, now: its labels (at any distance), text
 * in its own group within 48px of it, and the text of buttons or links next to it. Text a person
 * can't see (hidden, clipped to a pixel, transparent, tiny or off screen) doesn't count.
 */
export function readFieldLabels(selector: string): LabelReading | null {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const el = document.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
  if (!el) return null;
  const f = el.getBoundingClientRect();
  const transparent = (color: string): boolean => {
    const m = /rgba?\(([^)]*)\)/.exec(color);
    if (!m) return color === 'transparent';
    const parts = (m[1] ?? '').split(/[,/ ]+/).filter(Boolean);
    return parts.length >= 4 && Number(parts[3]) === 0;
  };
  const shown = (e: Element): boolean => {
    if (
      typeof e.checkVisibility === 'function' &&
      !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.right < 0 || r.bottom < 0) return false;
    const s = getComputedStyle(e);
    return !transparent(s.color) && parseFloat(s.fontSize) >= 4;
  };
  const near = (e: Element): boolean => {
    const r = e.getBoundingClientRect();
    const dx = Math.max(0, r.left - f.right, f.left - r.right);
    const dy = Math.max(0, r.top - f.bottom, f.top - r.bottom);
    return dx <= 48 && dy <= 48;
  };
  /** Visible text under `root`, element by element (the field's own content excluded). */
  const pieces = (root: Element, limit: number): { text: string; el: Element }[] => {
    const out: { text: string; el: Element }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const byParent = new Map<Element, string>();
    for (let n = walker.nextNode(); n && byParent.size < limit; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || el.contains(n) || parent.closest('script, style, template, noscript'))
        continue;
      const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!t || !shown(parent)) continue;
      byParent.set(parent, `${byParent.get(parent) ?? ''} ${t}`.trim());
    }
    for (const [e, text] of byParent) out.push({ text: text.slice(0, 120), el: e });
    return out;
  };
  const texts: LabelText[] = [];
  const seen = new Set<Element>();
  const add = (how: LabelText['how'], e: Element, text: string) => {
    if (seen.has(e) || texts.length >= 10) return;
    seen.add(e);
    texts.push({ text, how, selector: H.selector(e) });
  };
  const owners = [
    ...Array.from(el.labels ?? []),
    ...(el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((e): e is HTMLElement => e !== null),
  ];
  for (const owner of owners) {
    for (const p of pieces(owner, 10)) add('label', p.el, p.text);
  }
  // The field's own group: climb while the parent holds no other field (at most 4 levels).
  const controls =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  let group: Element = el;
  for (let i = 0; i < 4; i++) {
    const parent = group.parentElement;
    if (!parent || parent === document.body || parent.querySelectorAll(controls).length > 1) break;
    group = parent;
    if (parent instanceof HTMLFormElement) break;
  }
  if (group !== el) {
    for (const p of pieces(group, 30)) {
      if (!near(p.el)) continue;
      const how = p.el.closest('button, a[href], [role="button"], [role="link"], summary')
        ? 'button'
        : 'nearby';
      add(how, p.el, p.text);
    }
    for (const b of Array.from(
      group.querySelectorAll('input[type="submit"], input[type="button"]'),
    )) {
      const value = (b as HTMLInputElement).value.trim();
      if (value && shown(b) && near(b)) add('button', b, value.slice(0, 120));
    }
  }
  let placeholder = '';
  if (el.value === '' && el.placeholder.trim()) {
    const ph = getComputedStyle(el, '::placeholder');
    if (!transparent(ph.color)) placeholder = el.placeholder.trim().slice(0, 120);
  }
  return { placeholder, texts, hasValue: el.value !== '' };
}

/**
 * For each field: the visible text that tells people what to enter, before anything is typed or
 * submitted (states/format-cue-missing compares it with the errors after a submit).
 */
export function readInstructions(selectors: string[]): FieldInstructions[] {
  const shown = (e: Element): boolean => {
    if (
      typeof e.checkVisibility === 'function' &&
      !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = e.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };
  const visibleText = (root: Element, skip: Element | null): string => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let out = '';
    for (let n = walker.nextNode(); n && out.length < 600; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || (skip && skip.contains(n))) continue;
      if (parent.closest('script, style, template, noscript') || !shown(parent)) continue;
      out += ` ${n.textContent ?? ''}`;
    }
    return out.replace(/\s+/g, ' ').trim().slice(0, 600);
  };
  const byIds = (el: Element, attrs: string[]): Element[] =>
    attrs
      .flatMap((a) => (el.getAttribute(a) ?? '').split(/\s+/))
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((e): e is HTMLElement => e !== null);
  const controls =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  const out: FieldInstructions[] = [];
  for (const selector of selectors) {
    const el = document.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) continue;
    let group: Element = el;
    for (let i = 0; i < 4; i++) {
      const parent = group.parentElement;
      if (
        !parent ||
        parent === document.body ||
        parent instanceof HTMLFormElement ||
        parent.querySelectorAll(controls).length > 1
      )
        break;
      group = parent;
    }
    const labels = [...Array.from(el.labels ?? []), ...byIds(el, ['aria-labelledby'])];
    out.push({
      selector,
      label: labels
        .map((l) => visibleText(l, el))
        .join(' ')
        .trim(),
      described: byIds(el, ['aria-describedby', 'aria-errormessage'])
        .map((d) => visibleText(d, el))
        .join(' ')
        .trim(),
      nearby: group === el ? '' : visibleText(group, el),
      placeholder: el.value === '' ? el.placeholder.trim().slice(0, 120) : '',
      type: el instanceof HTMLTextAreaElement ? 'textarea' : el.type.toLowerCase(),
      autocomplete: el.getAttribute('autocomplete') ?? '',
      idName: `${el.id} ${el.getAttribute('name') ?? ''}`.trim(),
    });
  }
  return out;
}
