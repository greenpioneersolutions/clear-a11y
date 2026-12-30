/**
 * Functions that run inside the page via `page.evaluate`, for states/error-suggestion-missing.
 * Each one must be self-contained: no imports and no references to module scope. They expect
 * `ensureHelpers(page)` to have run. The decisions are made outside the page, in
 * `rules/error-suggestion-missing.ts`.
 */
import type { PageHelpers } from '@clear-a11y/browser';

/** A form field the page loads with an error message tied to it. */
export interface RenderedSuggestionField {
  selector: string;
  /** `input` type, or `textarea`. */
  type: string;
  pattern?: string;
  min?: string;
  max?: string;
  minLength?: number;
  maxLength?: number;
  step?: string;
  autocomplete: string;
  /** The id and name attributes, joined. */
  idName: string;
  /** Visible label text, without the error text a label may hold. */
  label: string;
  /** Visible text shown with the field that is not an error: label, hint, nearby text. */
  shown: string;
  /** The visible error messages tied to the field. */
  errors: { selector: string; text: string }[];
  /**
   * The field's current value (at most 80 characters); empty for a password, one-time code or
   * card field (`isSensitiveField`).
   */
  value: string;
  html: string;
}

/**
 * Fields in visible forms that the page loads with an error message tied to them (a form the
 * server sent back). A message is tied to a field when the field names it in aria-errormessage,
 * when it names it in aria-describedby and the message (or a box around it that holds no field)
 * has "error" or "invalid" in its id or class or role="alert", or when such a box sits in the
 * field's own area (its container that holds no other field, a wrapping label included). Forms
 * without a submit button count, because a page sent back by the server may show one anyway.
 */
export function collectRenderedSuggestionFields(args: {
  maxForms: number;
  maxFields: number;
}): RenderedSuggestionField[] {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const controlSel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  const hint = /error|invalid/i;
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const marked = (el: Element) =>
    hint.test(`${el.id} ${el.getAttribute('class') ?? ''}`) || el.getAttribute('role') === 'alert';
  const holdsControl = (el: Element) => el.matches(controlSel) || !!el.querySelector(controlSel);
  /** The element, or a box around it that holds no field, is marked as an error. */
  const inErrorBox = (el: Element): boolean => {
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
      if (holdsControl(p)) return false;
      if (marked(p)) return true;
    }
    return false;
  };
  const containerOf = (el: Element): Element => {
    const form = (el as HTMLInputElement).form;
    let c = el;
    while (c.parentElement && c.parentElement !== form && c.parentElement !== document.body) {
      if (c.parentElement.querySelectorAll(controlSel).length > 1) break;
      c = c.parentElement;
    }
    return c;
  };
  /** Visible text under `root`, skipping the field and the error boxes. */
  const textOf = (root: Element, field: Element, skip: readonly Element[]): string => {
    const parts: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && parts.length < 40; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || field.contains(parent) || skip.some((s) => s.contains(parent))) continue;
      if (parent.closest('script, style, template, noscript, option')) continue;
      const t = clean(n.textContent ?? '');
      if (t && visible(parent)) parts.push(t);
    }
    return parts.join(' ').slice(0, 400);
  };
  const out: RenderedSuggestionField[] = [];
  let seenForms = 0;
  for (const form of Array.from(document.forms)) {
    if (seenForms >= args.maxForms || out.length >= args.maxFields) break;
    if (form.method === 'dialog' || !visible(form)) continue;
    seenForms++;
    for (const e of Array.from(form.elements)) {
      if (out.length >= args.maxFields) break;
      if (!(e instanceof HTMLInputElement) && !(e instanceof HTMLTextAreaElement)) continue;
      const el = e as HTMLInputElement;
      const type = e instanceof HTMLTextAreaElement ? 'textarea' : el.type.toLowerCase();
      if (
        ['hidden', 'submit', 'button', 'reset', 'image', 'file', 'checkbox', 'radio'].includes(type)
      )
        continue;
      if (el.disabled || !visible(el)) continue;
      const ids = (attr: string) =>
        (el.getAttribute(attr) ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id))
          .filter(
            (r): r is HTMLElement => r !== null && visible(r) && clean(r.textContent ?? '') !== '',
          );
      const errors: Element[] = [...ids('aria-errormessage')];
      const hints: Element[] = [];
      for (const r of ids('aria-describedby')) (inErrorBox(r) ? errors : hints).push(r);
      const container = containerOf(el);
      if (container !== el) {
        const boxes = Array.from(container.querySelectorAll('*')).filter(
          (b) =>
            b !== el &&
            marked(b) &&
            !holdsControl(b) &&
            visible(b) &&
            clean(b.textContent ?? '') !== '',
        );
        for (const b of boxes) {
          if (!boxes.some((o) => o !== b && o.contains(b))) errors.push(b);
        }
      }
      // One element once: an error box can be both referenced and in the field's area.
      const unique = errors.filter(
        (x, i) => errors.indexOf(x) === i && !errors.some((o) => o !== x && o.contains(x)),
      );
      if (unique.length === 0) continue;
      const labels = Array.from(el.labels ?? []);
      const label = clean(labels.map((l) => textOf(l, el, unique)).join(' '));
      const placeholder = el.value === '' ? (el.getAttribute('placeholder') ?? '') : '';
      const shown = [
        label,
        ...hints.map((h) => textOf(h, el, unique)),
        container !== el ? textOf(container, el, unique) : '',
        placeholder,
      ]
        .filter(Boolean)
        .join(' ')
        .slice(0, 600);
      const attr = (name: string) => el.getAttribute(name);
      const min = attr('min');
      const max = attr('max');
      const pattern = attr('pattern');
      const step = attr('step');
      out.push({
        selector: H.selector(el),
        type,
        ...(pattern && type !== 'textarea' ? { pattern } : {}),
        ...(min !== null ? { min } : {}),
        ...(max !== null ? { max } : {}),
        ...(step !== null ? { step } : {}),
        ...(el.minLength > 0 ? { minLength: el.minLength } : {}),
        ...(el.maxLength > 0 ? { maxLength: el.maxLength } : {}),
        autocomplete: attr('autocomplete') ?? '',
        idName: `${el.id} ${attr('name') ?? ''}`.trim(),
        label,
        shown,
        errors: unique.slice(0, 3).map((x) => ({
          selector: H.selector(x),
          text: clean(x.textContent ?? '').slice(0, 300),
        })),
        // A secret's value is never read out of the page (see field-values.ts).
        value:
          type === 'password' ||
          (attr('autocomplete') ?? '')
            .toLowerCase()
            .split(/\s+/)
            .some(
              (t) =>
                ['one-time-code', 'current-password', 'new-password'].includes(t) ||
                t.startsWith('cc-'),
            )
            ? ''
            : el.value.slice(0, 80),
        html: H.snippet(el),
      });
    }
  }
  return out;
}
