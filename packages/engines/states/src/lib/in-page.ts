/**
 * Functions that run inside the page via `page.evaluate`. Each one must be self-contained: no
 * imports and no references to module scope. They expect `ensureHelpers(page)` to have run.
 */
import type { PageHelpers } from '@clear-a11y/browser';
import type { Candidate, Revealed } from './classify.js';
import type { FieldInfo } from './invalid-value.js';
import type { RawLook, RenderedField } from '../rules/error-color-only.js';
import type { Snapshot } from './visible-set-diff.js';

interface StateRegistry {
  ids: WeakMap<Element, number>;
  els: Map<number, Element>;
  next: number;
  styles: Record<string, string>;
  invalid: Record<string, string | null>;
  /** Icons next to each field before a submit (see `fieldCues`). */
  icons?: Record<string, number>;
}

declare global {
  interface Window {
    __clearA11yStates?: StateRegistry;
  }
}

export interface FormInfo {
  selector: string;
  /** id or name of the form, for the state id. */
  id: string;
  submit: string;
  submitName: string;
  noValidate: boolean;
  fields: FieldInfo[];
  /** Labels of the form's text fields, so Node can spot a CAPTCHA question ("What is 3 + 4?"). */
  fieldLabels?: string[];
}

export interface CandidateList {
  candidates: Candidate[];
  /** Controls that were not touched because their name looks destructive. */
  skipped: { selector: string; name: string }[];
}

export interface NewTextObservation {
  selector: string;
  text: string;
  /** Inside (or containing) an element the field references with aria-describedby/aria-errormessage, or inside its label. */
  associated: boolean;
}

export interface FieldObservation {
  selector: string;
  /** Label text (or another approximate accessible name). */
  name: string;
  ariaInvalidBefore: string | null;
  ariaInvalid: string | null;
  describedBy: string;
  errorMessage: string;
  focused: boolean;
  /** Border, background, shadow or text colour of the field changed after submitting. */
  styleChanged: boolean;
  /** New text that appeared in the field's own container (label, hint and message area). */
  texts: NewTextObservation[];
  html: string;
}

export interface ExpandedProbe {
  expanded: string | null;
  controls: string | null;
  /** Visibility of the element named by aria-controls (null when there is none). */
  controlledVisible: boolean | null;
}

/** Visible elements and the elements with their own text, keyed by a per-document id. */
export function pageSnapshot(max: number): Snapshot {
  const S = (window.__clearA11yStates ??= {
    ids: new WeakMap(),
    els: new Map(),
    next: 1,
    styles: {},
    invalid: {},
  });
  const keyOf = (el: Element): number => {
    let k = S.ids.get(el);
    if (!k) {
      k = S.next++;
      S.ids.set(el, k);
      S.els.set(k, el);
    }
    return k;
  };
  const skip = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META', 'BR', 'WBR']);
  const visible: [number, number][] = [];
  const texts: [number, string][] = [];
  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (let i = 0; i < all.length && visible.length < max; i++) {
    const el = all[i] as Element;
    if (skip.has(el.tagName)) continue;
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const k = keyOf(el);
    visible.push([k, el.parentElement ? keyOf(el.parentElement) : 0]);
    let own = '';
    for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) own += n.textContent ?? '';
    own = own.replace(/\s+/g, ' ').trim();
    if (own) texts.push([k, own.slice(0, 200)]);
  }
  return { visible, texts };
}

/** Describes revealed subtree roots by their snapshot keys. */
export function describeKeys(keys: number[]): Revealed[] {
  const S = window.__clearA11yStates;
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const out: Revealed[] = [];
  const selfOrInside = (el: Element, sel: string) => (el.matches(sel) ? el : el.querySelector(sel));
  for (const k of keys) {
    const el = S?.els.get(k);
    if (!el || !el.isConnected) continue;
    const dialog = selfOrInside(el, 'dialog[open], [role="dialog"], [role="alertdialog"]');
    const interactiveSel =
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
    out.push({
      selector: H.selector(el),
      id: el.id,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') ?? '',
      textLength: (el.textContent ?? '').replace(/\s+/g, ' ').trim().length,
      links: el.querySelectorAll('a[href]').length + (el.matches('a[href]') ? 1 : 0),
      interactive:
        el.querySelectorAll(interactiveSel).length + (el.matches(interactiveSel) ? 1 : 0),
      dialog: Boolean(dialog),
      dialogId: dialog?.id ?? '',
      menu: Boolean(selfOrInside(el, '[role="menu"], [role="menubar"], [role="listbox"]')),
      tabpanel: Boolean(selfOrInside(el, '[role="tabpanel"]')),
      tooltip: Boolean(selfOrInside(el, '[role="tooltip"]')),
      popover: el.hasAttribute('popover'),
      navLike: Boolean(selfOrInside(el, 'nav, ul, ol, [role="navigation"]')),
      inDetails: Boolean(el.closest('details[open]')) && el.tagName !== 'DETAILS',
    });
  }
  return out;
}

/** What the element at a candidate's selector is called now (`readCandidateNow`). */
export interface CandidateNow {
  /** The name `collectCandidates` would give it. */
  name: string;
  /** Every string a name could come from: aria-label, aria-labelledby text, value, label, title, text. */
  parts: string[];
}

/**
 * Runs in the page on one element (`locator.evaluate`): its name as `collectCandidates` reads it
 * (the same steps, repeated because page functions can't share code) and every string a name could
 * come from, the text cut at 200 characters. `tryCandidate` reads it just before it presses a
 * candidate on a page loaded again, so the element now at that selector is the one it chose.
 */
export function readCandidateNow(el: Element): CandidateNow {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  // The name, step for step as collectCandidates' nameOf reads it.
  const nameOf = (): string => {
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label;
    const ids = el.getAttribute('aria-labelledby');
    if (ids) {
      const t = clean(
        ids
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    if (el instanceof HTMLInputElement) {
      return clean(el.value || el.labels?.[0]?.textContent || '');
    }
    const text = clean(el.textContent);
    return text ? text.slice(0, 80) : (el.getAttribute('title') ?? '').trim();
  };
  const input = el instanceof HTMLInputElement ? el : null;
  const parts = [
    el.getAttribute('aria-label') ?? '',
    clean(
      (el.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
        .join(' '),
    ),
    input?.value ?? '',
    input?.labels?.[0]?.textContent ?? '',
    el.getAttribute('title') ?? '',
    clean(el.textContent).slice(0, 200),
  ];
  return { name: nameOf(), parts };
}

/** Controls worth activating, in priority order. Never returns links to other documents. */
export function collectCandidates(args: {
  max: number;
  destructive: string;
  /** `CAPTCHA_HINT_SELECTOR`: nothing in a CAPTCHA, or in a form that holds one, is pressed (#232). */
  captcha: string;
}): CandidateList {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const destructive = new RegExp(args.destructive, 'i');
  const nearCaptcha = (el: Element): boolean => {
    try {
      return !!el.closest(args.captcha) || !!el.closest('form')?.querySelector(args.captcha);
    } catch {
      return true;
    }
  };
  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label;
    const ids = el.getAttribute('aria-labelledby');
    if (ids) {
      const t = ids
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (t) return t;
    }
    if (el instanceof HTMLInputElement) {
      return (el.value || el.labels?.[0]?.textContent || '').replace(/\s+/g, ' ').trim();
    }
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, 80) : (el.getAttribute('title') ?? '').trim();
  };
  const sameDocument = (href: string): boolean => {
    try {
      const u = new URL(href, location.href);
      return (
        u.origin === location.origin &&
        u.pathname === location.pathname &&
        u.search === location.search
      );
    } catch {
      return false;
    }
  };
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const order = { toggle: 0, summary: 1, tab: 2, button: 3, tooltip: 4 } as const;
  const candidates: Candidate[] = [];
  const skipped: CandidateList['skipped'] = [];
  const seen = new Set<string>();
  const all = document.body ? Array.from(document.body.querySelectorAll('*')) : [];
  for (const el of all) {
    if (!(el instanceof HTMLElement) || el.tagName === 'IFRAME') continue;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') ?? '';
    const has = (a: string) => el.hasAttribute(a);
    const toggleData = el
      .getAttributeNames()
      .some((n) => n.startsWith('data-') && n.includes('toggle'));
    let reason: Candidate['reason'] | undefined;
    if (tag === 'summary' && el.parentElement instanceof HTMLDetailsElement) {
      reason = el.parentElement.open ? undefined : 'summary';
    } else if (role === 'tab') {
      reason = el.getAttribute('aria-selected') === 'true' ? undefined : 'tab';
    } else if (
      has('aria-expanded') ||
      has('aria-haspopup') ||
      has('aria-controls') ||
      has('popovertarget') ||
      toggleData
    ) {
      reason = el.getAttribute('aria-expanded') === 'true' ? undefined : 'toggle';
    } else if (el.getAttribute('title')?.trim() || has('aria-describedby')) {
      reason = 'tooltip';
    } else if (tag === 'button' || role === 'button') {
      reason = 'button';
    }
    if (!reason) continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const formOwner = (el as HTMLButtonElement | HTMLInputElement).form;
    const type = (el as HTMLButtonElement | HTMLInputElement).type;
    if (
      formOwner &&
      ((tag === 'button' && type === 'submit') ||
        (tag === 'input' && (type === 'submit' || type === 'image')))
    )
      continue; // form submission is explored separately
    const isField = tag === 'input' || tag === 'select' || tag === 'textarea';
    if (isField && reason !== 'tooltip' && reason !== 'toggle') continue;
    if (tag === 'a' && has('href') && !sameDocument(el.getAttribute('href') ?? '')) continue;
    if (!visible(el)) continue;
    if (nearCaptcha(el)) continue;
    const selector = H.selector(el);
    if (seen.has(selector)) continue;
    seen.add(selector);
    const name = nameOf(el);
    if (destructive.test(name)) {
      skipped.push({ selector, name });
      continue;
    }
    const attr = (a: string) => el.getAttribute(a) ?? undefined;
    candidates.push({
      selector,
      reason,
      name,
      tag,
      role,
      id: el.id,
      expanded: attr('aria-expanded'),
      // A summary controls its <details>.
      controls:
        attr('aria-controls') ??
        (reason === 'summary' ? el.parentElement?.id || undefined : undefined),
      haspopup: attr('aria-haspopup'),
      popovertarget: attr('popovertarget'),
      inHeading: Boolean(el.closest('h1, h2, h3, h4, h5, h6, [role="heading"]')),
      clickable:
        !isField &&
        (reason !== 'tooltip' ||
          tag === 'button' ||
          tag === 'summary' ||
          role === 'button' ||
          (tag === 'a' && has('href'))),
    });
  }
  candidates.sort((a, b) => order[a.reason] - order[b.reason]);
  return { candidates: candidates.slice(0, args.max), skipped };
}

/** Visible forms that have a submit control whose name is not destructive. */
export function collectForms(args: {
  max: number;
  destructive: string;
  /** `CAPTCHA_HINT_SELECTOR`: a form that holds a CAPTCHA is never submitted (#232). */
  captcha: string;
}): {
  forms: FormInfo[];
  skipped: { selector: string; name: string }[];
} {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const destructive = new RegExp(args.destructive, 'i');
  const hasCaptcha = (form: HTMLFormElement): boolean => {
    try {
      return form.querySelector(args.captcha) !== null;
    } catch {
      return true;
    }
  };
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const forms: FormInfo[] = [];
  const skipped: { selector: string; name: string }[] = [];
  for (const form of Array.from(document.forms)) {
    if (forms.length >= args.max) break;
    if (!visible(form) || form.method === 'dialog' || hasCaptcha(form)) continue;
    const elements = Array.from(form.elements) as HTMLElement[];
    const submit = elements.find(
      (e) =>
        (e instanceof HTMLButtonElement && e.type === 'submit') ||
        (e instanceof HTMLInputElement && (e.type === 'submit' || e.type === 'image')),
    ) as HTMLButtonElement | HTMLInputElement | undefined;
    if (!submit || !visible(submit) || submit.disabled) continue;
    const submitName = (
      submit.getAttribute('aria-label') ||
      (submit instanceof HTMLInputElement ? submit.value : submit.textContent) ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (destructive.test(submitName)) {
      skipped.push({ selector: H.selector(submit), name: submitName });
      continue;
    }
    const fields: FieldInfo[] = [];
    for (const e of elements) {
      const isInput = e instanceof HTMLInputElement;
      if (!isInput && !(e instanceof HTMLSelectElement) && !(e instanceof HTMLTextAreaElement))
        continue;
      if (
        isInput &&
        ['hidden', 'submit', 'button', 'reset', 'image', 'file'].includes(e.type.toLowerCase())
      )
        continue;
      if (!visible(e) || (e as HTMLInputElement).disabled) continue;
      const input = e as HTMLInputElement;
      const min = input.getAttribute('min');
      const max = input.getAttribute('max');
      const pattern = input.getAttribute('pattern');
      const step = input.getAttribute('step');
      fields.push({
        selector: H.selector(e),
        tag: e.tagName.toLowerCase(),
        type: isInput ? input.type.toLowerCase() : e.tagName.toLowerCase(),
        required: input.required,
        ...(input.minLength > 0 ? { minLength: input.minLength } : {}),
        ...(input.maxLength > 0 ? { maxLength: input.maxLength } : {}),
        ...(min !== null ? { min } : {}),
        ...(max !== null ? { max } : {}),
        ...(pattern ? { pattern } : {}),
        ...(step !== null ? { step } : {}),
      });
    }
    if (fields.length === 0) continue;
    const fieldLabels = fields
      .map((f) => {
        const el = document.querySelector(f.selector) as HTMLInputElement | null;
        const labels = el?.labels ? Array.from(el.labels).map((l) => l.textContent ?? '') : [];
        return [
          ...labels,
          el?.getAttribute('aria-label') ?? '',
          el?.getAttribute('placeholder') ?? '',
        ]
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200);
      })
      .filter(Boolean);
    forms.push({
      selector: H.selector(form),
      id: form.id || form.getAttribute('name') || '',
      submit: H.selector(submit),
      submitName,
      noValidate: form.noValidate,
      fields,
      fieldLabels,
    });
  }
  return { forms, skipped };
}

/**
 * Records (phase "before") or compares (phase "after") the state of form fields around a submit.
 * In the "after" phase, `newTextKeys` are snapshot keys of elements whose text appeared.
 */
export function observeFields(args: {
  fields: string[];
  phase: 'before' | 'after';
  newTextKeys: number[];
}): FieldObservation[] {
  const S = window.__clearA11yStates as StateRegistry; // created by pageSnapshot
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const controlSel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  const containerOf = (el: Element): Element => {
    const form = (el as HTMLInputElement).form;
    let c = el;
    while (c.parentElement && c.parentElement !== form && c.parentElement !== document.body) {
      if (c.parentElement.querySelectorAll(controlSel).length > 1) break;
      c = c.parentElement;
    }
    return c;
  };
  const styleSig = (el: Element): string => {
    const s = getComputedStyle(el);
    return [
      s.borderTopColor,
      s.borderRightColor,
      s.borderBottomColor,
      s.borderLeftColor,
      s.borderTopWidth,
      s.backgroundColor,
      s.boxShadow,
      s.color,
    ].join('|');
  };
  const out: FieldObservation[] = [];
  for (const sel of args.fields) {
    const el = document.querySelector(sel) as HTMLInputElement | null;
    if (!el) continue;
    if (args.phase === 'before') {
      S.styles[sel] = styleSig(el);
      S.invalid[sel] = el.getAttribute('aria-invalid');
      continue;
    }
    const refIds = [
      ...(el.getAttribute('aria-describedby') ?? '').split(/\s+/),
      ...(el.getAttribute('aria-errormessage') ?? '').split(/\s+/),
    ].filter(Boolean);
    const refs = refIds
      .map((id) => document.getElementById(id))
      .filter((r): r is HTMLElement => r !== null);
    const labels = Array.from(el.labels ?? []);
    const container = containerOf(el);
    const texts: NewTextObservation[] = [];
    for (const k of args.newTextKeys) {
      const t = S.els.get(k);
      if (!t || !t.isConnected || !container.contains(t) || labels.some((l) => l === t)) continue;
      // Text inside the field's own label that was already there is not new; new label text is.
      texts.push({
        selector: H.selector(t),
        text: (t.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
        associated:
          refs.some((r) => r.contains(t) || t.contains(r)) || labels.some((l) => l.contains(t)),
      });
    }
    out.push({
      selector: sel,
      name: (labels[0]?.textContent ?? el.getAttribute('aria-label') ?? el.name ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
      ariaInvalidBefore: S.invalid[sel] ?? null,
      ariaInvalid: el.getAttribute('aria-invalid'),
      describedBy: el.getAttribute('aria-describedby') ?? '',
      errorMessage: el.getAttribute('aria-errormessage') ?? '',
      focused: document.activeElement === el,
      styleChanged: S.styles[sel] !== undefined && S.styles[sel] !== styleSig(el),
      texts,
      html: H.snippet(el),
    });
  }
  return out;
}

/** aria-expanded of a trigger and the visibility of the element it controls. */
export function expandedProbe(selector: string): ExpandedProbe {
  const el = document.querySelector(selector);
  const expanded = el?.getAttribute('aria-expanded') ?? null;
  const controls = el?.getAttribute('aria-controls')?.trim() || null;
  const target = controls ? document.getElementById(controls.split(/\s+/)[0] ?? '') : null;
  let controlledVisible: boolean | null = null;
  if (target) {
    const r = target.getBoundingClientRect();
    controlledVisible =
      (typeof target.checkVisibility !== 'function' ||
        target.checkVisibility({ opacityProperty: true, visibilityProperty: true })) &&
      r.width > 0 &&
      r.height > 0;
  }
  return { expanded, controls, controlledVisible };
}

/** The form has fields failing native constraint validation (browser bubbles, no DOM). */
export function hasNativeInvalid(formSelector: string): boolean {
  const form = document.querySelector(formSelector) as HTMLFormElement | null;
  return Boolean(form && !form.noValidate && form.querySelector(':invalid'));
}

/** The computed styles of each control that can carry an error colour (see `toLook`). */
export function readLooks(selectors: string[]): Record<string, RawLook> {
  const out: Record<string, RawLook> = {};
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const s = getComputedStyle(el);
    out[sel] = {
      border: (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => ({
        color: s.getPropertyValue(`border-${side.toLowerCase()}-color`),
        style: s.getPropertyValue(`border-${side.toLowerCase()}-style`),
        width: s.getPropertyValue(`border-${side.toLowerCase()}-width`),
      })),
      outline: { color: s.outlineColor, style: s.outlineStyle, width: s.outlineWidth },
      backgroundColor: s.backgroundColor,
      color: s.color,
      boxShadow: s.boxShadow,
      backgroundImage: s.backgroundImage,
    };
  }
  return out;
}

/** What, other than colour, could identify a field's error (input to `detectErrorColorOnly`). */
export interface FieldCues {
  selector: string;
  /** Label text (or another approximate accessible name). */
  name: string;
  ariaInvalid: string | null;
  /** aria-describedby or aria-errormessage points at visible, non-empty text. */
  linkedMessage: boolean;
  /** Text next to the field, outside its label (phase "after": only text that appeared). */
  nearbyText: boolean;
  /** An icon next to the field (phase "after": only when more appeared). */
  icon: boolean;
  /** A visible link elsewhere points at the field (`href="#id"`), as error summaries do. */
  linkedFromElsewhere: boolean;
  /**
   * Text elsewhere that may name the field: in phase "after" the text that appeared outside the
   * field's container; in phase "rendered" the text of alerts and error, summary or message boxes.
   */
  elsewhereText: string;
  focused: boolean;
  html: string;
}

/**
 * Looks for non-colour cues around form fields. Phase "before" only counts icons next to each
 * field (a submit follows). Phase "after" compares with that and looks only at text that appeared
 * (`newTextKeys`, snapshot keys). Phase "rendered" (a page that loads with its errors shown) counts
 * everything visible, so any text or icon near the field counts as a cue.
 */
export function fieldCues(args: {
  fields: string[];
  phase: 'before' | 'after' | 'rendered';
  newTextKeys: number[];
}): FieldCues[] {
  const S: StateRegistry = (window.__clearA11yStates ??= {
    ids: new WeakMap(),
    els: new Map(),
    next: 1,
    styles: {},
    invalid: {},
  });
  const icons = (S.icons ??= {});
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const controlSel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
  const containerOf = (el: Element): Element => {
    const form = (el as HTMLInputElement).form;
    let c = el;
    while (c.parentElement && c.parentElement !== form && c.parentElement !== document.body) {
      if (c.parentElement.querySelectorAll(controlSel).length > 1) break;
      c = c.parentElement;
    }
    return c;
  };
  /** Visible text nodes under `root`, skipping subtrees for which `skip` is true. */
  const textNodes = (root: Node, skip: (el: Element) => boolean): Text[] => {
    const out: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < 2000; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !clean(n.textContent ?? '')) continue;
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OPTION'].includes(parent.tagName)) continue;
      if (skip(parent) || !visible(parent)) continue;
      out.push(n as Text);
    }
    return out;
  };
  /** Within 40px of the field on both axes (for flat markup, where the container is the field). */
  const close = (a: Element, b: Element): boolean => {
    const r = a.getBoundingClientRect();
    const f = b.getBoundingClientRect();
    const dx = Math.max(0, r.left - f.right, f.left - r.right);
    const dy = Math.max(0, r.top - f.bottom, f.top - r.bottom);
    return dx <= 40 && dy <= 40;
  };
  const iconCount = (container: Element, el: Element): number => {
    let n = 0;
    const iconSel = 'img, svg, [role="img"]';
    for (const i of Array.from(container.querySelectorAll(iconSel))) {
      if (!el.contains(i) && visible(i)) n++;
    }
    const all = [container, ...Array.from(container.querySelectorAll('*'))].slice(0, 60);
    for (const e of all) {
      if (e === el || !visible(e)) continue;
      for (const pseudo of ['::before', '::after']) {
        const p = getComputedStyle(e, pseudo);
        const content = p.content;
        if (!content || content === 'none' || content === 'normal') continue;
        if (content !== '""' || p.backgroundImage !== 'none' || p.maskImage !== 'none') n++;
      }
    }
    return n;
  };
  const boxes =
    '[role="alert"], [role="status"], [aria-live], [class*="error" i], [id*="error" i], [class*="summary" i], [class*="problem" i], [class*="alert" i], [class*="message" i], [class*="notice" i], [class*="validation" i], [class*="feedback" i]';
  const out: FieldCues[] = [];
  for (const sel of args.fields) {
    const el = document.querySelector(sel) as HTMLInputElement | null;
    if (!el) continue;
    const container = containerOf(el);
    if (args.phase === 'before') {
      icons[sel] = iconCount(container, el);
      continue;
    }
    const appeared =
      args.phase === 'after'
        ? args.newTextKeys
            .map((k) => S.els.get(k))
            .filter((t): t is Element => Boolean(t && t.isConnected))
        : [];
    const isNew = (n: Element) => appeared.some((t) => t.contains(n));
    const labels = Array.from(el.labels ?? []);
    const inLabel = (n: Element) => labels.some((l) => l.contains(n));
    // The name comes from the label text that was already there (a library may add its message
    // to the label, or add the message as a second label).
    const labelText = clean(
      labels
        .flatMap((l) => textNodes(l, (p) => el.contains(p) || isNew(p)))
        .map((t) => t.textContent ?? '')
        .join(' '),
    );
    const labelledBy = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
      .join(' ');
    const name = clean(
      labelText ||
        labelledBy ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        '',
    );
    const refs = [
      ...(el.getAttribute('aria-describedby') ?? '').split(/\s+/),
      ...(el.getAttribute('aria-errormessage') ?? '').split(/\s+/),
    ]
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((r): r is HTMLElement => r !== null);
    const linkedMessage = refs.some((r) => visible(r) && clean(r.textContent ?? '') !== '');
    const linksHere = (a: Element) =>
      Boolean(el.id) &&
      a.matches('a[href]') &&
      (a.getAttribute('href') ?? '').endsWith(`#${el.id}`) &&
      !container.contains(a) &&
      visible(a);
    const flat = container === el;
    let nearbyText: boolean;
    let linkedFromElsewhere: boolean;
    let elsewhereText: string;
    let icon: boolean;
    if (args.phase === 'after') {
      const own = (t: Element) =>
        (container.contains(t) || (flat && close(t, el))) && !el.contains(t);
      // New text in the field's label counts too: it was not there before the submit.
      nearbyText = appeared.some(own);
      const elsewhere = appeared.filter((t) => !own(t) && !el.contains(t));
      linkedFromElsewhere = elsewhere.some((t) => {
        const a = t.closest('a[href]');
        return (
          (a !== null && linksHere(a)) || Array.from(t.querySelectorAll('a[href]')).some(linksHere)
        );
      });
      elsewhereText = clean(elsewhere.map((t) => t.textContent ?? '').join(' ')).slice(0, 3000);
      icon = iconCount(container, el) > (icons[sel] ?? 0);
    } else {
      const near = textNodes(container, (p) => el.contains(p) || inLabel(p));
      // A label with more than one piece of text may hold the message too ("Postcode Enter a postcode").
      const labelRuns = new Set(
        labels.flatMap((l) => textNodes(l, (p) => el.contains(p))).map((t) => t.parentElement),
      );
      const beside =
        flat &&
        Array.from(el.parentElement?.children ?? []).some(
          (c) =>
            c !== el &&
            !inLabel(c) &&
            !c.contains(el) &&
            visible(c) &&
            close(c, el) &&
            clean(c.textContent ?? '') !== '' &&
            !labels.includes(c as HTMLLabelElement),
        );
      nearbyText = near.length > 0 || labelRuns.size > 1 || beside;
      linkedFromElsewhere = Array.from(document.querySelectorAll('a[href]')).some(linksHere);
      elsewhereText = clean(
        Array.from(document.querySelectorAll(boxes))
          .filter((b) => !b.contains(el) && !container.contains(b) && !inLabel(b) && visible(b))
          .map((b) => b.textContent ?? '')
          .join(' '),
      ).slice(0, 3000);
      icon = iconCount(container, el) > 0;
    }
    out.push({
      selector: sel,
      name,
      ariaInvalid: el.getAttribute('aria-invalid'),
      linkedMessage,
      nearbyText,
      icon,
      linkedFromElsewhere,
      elsewhereText,
      focused: document.activeElement === el,
      html: H.snippet(el),
    });
  }
  return out;
}

/**
 * Text-like fields, text areas and selects in visible forms, grouped by form and kind, with a
 * sign of whether the page shows an error state. Used on the default page to find errors the page
 * loads with (a form the server sent back). Looks are read separately with `readLooks`.
 */
export function collectRenderedFields(args: {
  maxForms: number;
  maxFields: number;
}): Omit<RenderedField, 'look'>[] {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const TEXT_TYPES = new Set([
    'text',
    'email',
    'tel',
    'url',
    'search',
    'password',
    'number',
    'date',
    'datetime-local',
    'month',
    'week',
    'time',
  ]);
  const hint = /error|invalid/i;
  const alerts = Array.from(
    document.querySelectorAll('[role="alert"], [aria-live="assertive"]'),
  ).filter((a) => visible(a) && (a.textContent ?? '').trim() !== '');
  const out: Omit<RenderedField, 'look'>[] = [];
  let forms = 0;
  for (const form of Array.from(document.forms)) {
    if (forms >= args.maxForms) break;
    if (!visible(form) || form.method === 'dialog') continue;
    forms++;
    const formSel = H.selector(form);
    // An alert inside the form, or before it (an error summary above the form).
    const alertShown = alerts.some(
      (a) =>
        form.contains(a) ||
        Boolean(a.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    let n = 0;
    for (const e of Array.from(form.elements)) {
      if (n >= args.maxFields) break;
      let kind: string;
      if (e instanceof HTMLInputElement) {
        if (!TEXT_TYPES.has(e.type.toLowerCase())) continue;
        kind = 'text';
      } else if (e instanceof HTMLTextAreaElement) kind = 'textarea';
      else if (e instanceof HTMLSelectElement) kind = 'select';
      else continue;
      const field = e as HTMLInputElement;
      if (field.disabled || field.readOnly || !visible(field)) continue;
      n++;
      const wrapper = field.parentElement;
      const fieldSign =
        field.getAttribute('aria-invalid') === 'true' ||
        hint.test(`${field.id} ${field.getAttribute('class') ?? ''}`) ||
        Boolean(
          wrapper &&
          wrapper !== form &&
          hint.test(`${wrapper.id} ${wrapper.getAttribute('class') ?? ''}`),
        );
      out.push({
        selector: H.selector(field),
        group: `${formSel}|${kind}`,
        errorSign: alertShown || fieldSign,
        // The browser describes these on submit; and CSS like input:invalid paints required
        // fields red before anyone has typed, which is not an error the page reports.
        nativeInvalid: field.matches(':invalid') && (!form.noValidate || !fieldSign),
        focused: document.activeElement === field,
      });
    }
  }
  return out;
}
