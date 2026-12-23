/**
 * Functions that run inside the page via `page.evaluate`, for states/error-names-no-field. Each one
 * must be self-contained: no imports and no references to module scope. They expect
 * `ensureHelpers(page)` to have run. The decisions are made outside the page, in
 * `rules/error-names-no-field.ts`.
 */
import type { PageHelpers } from '@clear-a11y/browser';

/** A text that may be the form's error message. */
export interface MessageRaw {
  selector: string;
  /** The text, spaces collapsed, at most 600 characters. */
  text: string;
  /** Ids the message links to (`href="#id"`), as error summaries do. */
  links: string[];
  /** For a box shown on page load: what marks it as an error box (see `isErrorBox`). */
  role: string;
  ariaLive: string;
  idClass: string;
  html: string;
}

/** One field of a form, before the rule decides whether anything marks it as wrong. */
export interface FieldRaw {
  selector: string;
  id: string;
  /** Radio buttons and checkboxes of one name share a group; other fields are their own group. */
  group: string;
  /** Label (or other approximate name) and the legend of the field's fieldset. */
  names: string[];
  ariaInvalid: boolean;
  /**
   * aria-describedby or aria-errormessage points at visible text (after a submit: at text that
   * appeared).
   */
  linkedMessage: boolean;
  /** The field or its wrapper has an id or class with "error" or "invalid" in it. */
  errorClass: boolean;
  /** Page load only: text next to the field, outside its label, for `nearbyErrorText`. */
  nearby: { text: string; errorClass: boolean }[];
}

export interface RenderedErrorForm {
  selector: string;
  /** Boxes in the form, or just before it, that could hold an error message. */
  messages: MessageRaw[];
  fields: FieldRaw[];
}

/**
 * The fields of a form (`fields`, selectors), read for the rule; and, when `newTextKeys` is given
 * (after a submit), the new text outside every field's own area, grouped into messages. With
 * `rendered`, also the text next to each field, for a page that loads with its errors shown.
 */
export function readErrorFields(args: {
  fields: string[];
  rendered: boolean;
  newTextKeys: number[];
}): { fields: FieldRaw[]; messages: MessageRaw[] } {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const S = window.__clearA11yStates as { els: Map<number, Element> } | undefined;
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
  const idClass = (el: Element) => `${el.id} ${el.getAttribute('class') ?? ''}`;
  const containerOf = (el: Element): Element => {
    const form = (el as HTMLInputElement).form;
    let c = el;
    while (c.parentElement && c.parentElement !== form && c.parentElement !== document.body) {
      if (c.parentElement.querySelectorAll(controlSel).length > 1) break;
      c = c.parentElement;
    }
    return c;
  };
  const textOf = (ids: string | null) =>
    (ids ?? '')
      .split(/\s+/)
      .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
      .join(' ');
  const els = args.fields
    .map((sel) => document.querySelector(sel))
    .filter((e): e is HTMLInputElement => e !== null);
  const containers = els.map(containerOf);
  const appeared = args.rendered
    ? []
    : args.newTextKeys
        .map((k) => S?.els.get(k))
        .filter((t): t is Element => Boolean(t && t.isConnected));
  const fields: FieldRaw[] = [];
  for (const [i, el] of els.entries()) {
    const container = containers[i] ?? el;
    const labels = Array.from(el.labels ?? []);
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    const group =
      (type === 'radio' || type === 'checkbox') && el.name
        ? `${type}:${el.name}`
        : (args.fields[i] ?? '');
    const name = clean(
      labels.map((l) => l.textContent ?? '').join(' ') ||
        textOf(el.getAttribute('aria-labelledby')) ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        '',
    );
    const legend = clean(el.closest('fieldset')?.querySelector('legend')?.textContent ?? '');
    const refs = [
      ...(el.getAttribute('aria-describedby') ?? '').split(/\s+/),
      ...(el.getAttribute('aria-errormessage') ?? '').split(/\s+/),
    ]
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((r): r is HTMLElement => r !== null);
    const wrapper = el.parentElement;
    const nearby: FieldRaw['nearby'] = [];
    if (args.rendered) {
      const inErrorBox = (n: Element, stop: Element) => {
        for (let p: Element | null = n; p && p !== stop; p = p.parentElement) {
          if (hint.test(idClass(p)) || p.getAttribute('role') === 'alert') return true;
        }
        return false;
      };
      if (container !== el) {
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n && nearby.length < 5; n = walker.nextNode()) {
          const parent = n.parentElement;
          const text = clean(n.textContent ?? '');
          if (!parent || !text || el.contains(parent) || !visible(parent)) continue;
          if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OPTION'].includes(parent.tagName))
            continue;
          const label = labels.find((l) => l.contains(parent));
          // The label's own words are its name, not a message, unless they sit in an error box.
          if (label && !inErrorBox(parent, label)) continue;
          nearby.push({ text: text.slice(0, 400), errorClass: inErrorBox(parent, container) });
        }
      } else {
        // Flat markup: the elements just before and after the field.
        const step = (dir: 'previousElementSibling' | 'nextElementSibling') => {
          let s = el[dir];
          while (s && s.tagName === 'BR') s = s[dir];
          return s;
        };
        for (const s of [step('previousElementSibling'), step('nextElementSibling')]) {
          if (!s || s.tagName === 'LABEL' || s.matches(controlSel) || !visible(s)) continue;
          if (s.querySelector(controlSel) || s.querySelector('label')) continue;
          const text = clean(s.textContent ?? '');
          if (text)
            nearby.push({
              text: text.slice(0, 400),
              errorClass: inErrorBox(s, s.parentElement ?? s),
            });
        }
      }
    }
    fields.push({
      selector: args.fields[i] ?? '',
      id: el.id,
      group,
      names: [name, legend].filter((n) => n !== ''),
      ariaInvalid: el.getAttribute('aria-invalid') === 'true',
      // After a submit only a linked message with new text counts (a hint was linked before).
      linkedMessage: refs.some(
        (r) =>
          visible(r) &&
          clean(r.textContent ?? '') !== '' &&
          (args.rendered || appeared.some((t) => r.contains(t) || t.contains(r))),
      ),
      errorClass:
        hint.test(idClass(el)) ||
        Boolean(wrapper && wrapper !== el.form && hint.test(idClass(wrapper))),
      nearby,
    });
  }
  const messages: MessageRaw[] = [];
  if (!args.rendered && S) {
    const boxSel =
      '[role="alert"], [role="status"], [aria-live], [class*="error" i], [id*="error" i], [class*="summary" i], [class*="problem" i], [class*="validation" i]';
    const seen = new Set<Element>();
    for (const t of appeared) {
      if (!visible(t)) continue;
      if (els.some((f) => f.contains(t)) || containers.some((c) => c.contains(t))) continue;
      let box = t.closest(boxSel) ?? t;
      // A box that holds a field is a section of the form, not a message.
      if (box !== t && box.querySelector(controlSel)) box = t;
      if (seen.has(box)) continue;
      seen.add(box);
      const links = [box, ...Array.from(box.querySelectorAll('a[href]'))]
        .map((a) => a.getAttribute('href') ?? '')
        .filter((h) => h.startsWith('#') && h.length > 1)
        .map((h) => h.slice(1));
      messages.push({
        selector: H.selector(box),
        text: clean(box.textContent ?? '').slice(0, 600),
        links,
        role: box.getAttribute('role') ?? '',
        ariaLive: box.getAttribute('aria-live') ?? '',
        idClass: idClass(box),
        html: H.snippet(box),
      });
      if (messages.length >= 10) break;
    }
  }
  return { fields, messages };
}

/**
 * Forms shown on page load with a box that could hold an error message: inside the form, or
 * just before it (the form is one of the next four elements beside the box). Boxes are visible
 * elements with text that carry `role="alert"`, `aria-live`, or an id or class with "error",
 * "invalid", "validation" or "problem"; boxes that hold a field, or sit in one field's own area,
 * are skipped (those are the field's own message). Only the outermost of nested boxes is kept.
 * Forms with a single field count too.
 */
export function collectRenderedErrorForms(args: {
  maxForms: number;
  maxFields: number;
}): { selector: string; fields: string[]; messages: MessageRaw[] }[] {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const controlSel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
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
  const boxSel =
    '[role="alert"], [aria-live], [id*="error" i], [class*="error" i], [id*="invalid" i], [class*="invalid" i], [class*="validation" i], [class*="problem" i]';
  const forms = Array.from(document.forms).filter((f) => f.method !== 'dialog' && visible(f));
  const boxes = Array.from(document.querySelectorAll(boxSel)).filter(
    (b) =>
      b.tagName !== 'FORM' &&
      !b.matches(controlSel) &&
      !b.querySelector(controlSel) &&
      visible(b) &&
      clean(b.textContent ?? '') !== '',
  );
  // The outermost box only: an alert holding an error paragraph is one message.
  const outer = boxes.filter((b) => !boxes.some((o) => o !== b && o.contains(b)));
  const out: { selector: string; fields: string[]; messages: MessageRaw[] }[] = [];
  for (const form of forms) {
    if (out.length >= args.maxForms) break;
    const controls = Array.from(form.elements).filter(
      (e) =>
        e.matches(controlSel) &&
        (e as HTMLInputElement).type !== 'file' &&
        !(e as HTMLInputElement).disabled &&
        visible(e),
    );
    // One field is enough: a message such as "Invalid value for age." can name it and still not
    // say what is wrong. The "names no field" check itself needs two questions.
    if (controls.length === 0) continue;
    const ownArea = (b: Element) =>
      controls.some((c) => {
        let a: Element = c;
        while (a.parentElement && a.parentElement !== form && a.parentElement !== document.body) {
          if (a.parentElement.querySelectorAll(controlSel).length > 1) break;
          a = a.parentElement;
        }
        return a !== c && a.contains(b);
      });
    const mine = outer.filter((b) => {
      if (form.contains(b)) return !ownArea(b);
      // Just before the form: outside any form, and the form (or the element holding it) is one
      // of the next four elements beside the box, with no other form in between. A page's error
      // banner far from the form (a "404" block above a newsletter form) is not its message.
      if (b.closest('form')) return false;
      let s = b.nextElementSibling;
      for (let i = 0; s && i < 4; i++, s = s.nextElementSibling) {
        if (s === form || s.contains(form)) return true;
        if (s.matches('form') || s.querySelector('form')) return false;
      }
      return false;
    });
    if (mine.length === 0) continue;
    out.push({
      selector: H.selector(form),
      fields: controls.slice(0, args.maxFields).map((c) => H.selector(c)),
      messages: mine.slice(0, 10).map((b) => ({
        selector: H.selector(b),
        text: clean(b.textContent ?? '').slice(0, 600),
        links: [b, ...Array.from(b.querySelectorAll('a[href]'))]
          .map((a) => a.getAttribute('href') ?? '')
          .filter((h) => h.startsWith('#') && h.length > 1)
          .map((h) => h.slice(1)),
        role: b.getAttribute('role') ?? '',
        ariaLive: b.getAttribute('aria-live') ?? '',
        idClass: `${b.id} ${b.getAttribute('class') ?? ''}`,
        html: H.snippet(b),
      })),
    });
  }
  return out;
}
