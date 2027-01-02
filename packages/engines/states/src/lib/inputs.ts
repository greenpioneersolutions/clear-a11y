import type { Page, PageHelpers } from '@clear-a11y/browser';
import {
  findWarning,
  type InputChangeObservation,
  type NoticePart,
  type WarningCheck,
} from '../rules/context-change-on-input.js';
import { snapshot } from './actions.js';
import type { CustomControlRaw, CustomRole, InputCandidate } from './custom-controls.js';
import {
  FOCUS_ONLY_POLL_MS,
  FOCUS_ONLY_WAIT_MS,
  focusOnlySettled,
  skipAfterFocus,
  type AfterFocus,
} from './input-probes.js';
import type { StatesOptions } from './options.js';
import { isDestructiveName, sameDocument } from './safety.js';
import { visibleSetDiff } from './visible-set-diff.js';
import { openIsReplaceable } from './window-open-guard.js';

export type { InputCandidate } from './custom-controls.js';

/**
 * Form controls worth changing, in DOM order, at most `max`. Native ones are decided here: single
 * selects (an option other than the current one), multi-selects (one more option on top of the
 * chosen ones), checkboxes and switches, one unchecked radio per group, text-like inputs and text
 * areas, and date and time fields (described here; `mergeCandidates` plans their keys). Custom (ARIA) controls (comboboxes, listboxes,
 * checkboxes, switches, radio buttons, sliders) and native range inputs are only described here;
 * `planCustomControl` decides how to change them. Skips hidden, disabled, read-only and inert
 * controls and anything whose name or chosen option looks destructive. With `within`, only
 * controls inside those elements (the content a state revealed) are read. `hidden` counts controls
 * inside hidden content (a closed dialog, a collapsed panel, another tab): an opened state may show
 * them. `truncated` is true when `max` stopped the read. Self-contained: runs in the page.
 *
 * For each control it reads the text around it by where it sits (`notice`): label, description,
 * legend, group label and title, and the text before and after it in reading order in its form or
 * container (plus the element just before a form), visually hidden text and icon names included.
 */
export function collectInputs(args: {
  max: number;
  destructive: string;
  within?: string[];
  /** `CAPTCHA_HINT_SELECTOR`: no control in a CAPTCHA, or in a form that holds one, is changed (#232). */
  captcha: string;
}): {
  inputs: (InputCandidate & { order: number })[];
  custom: CustomControlRaw[];
  skipped: { selector: string; name: string }[];
  hidden: number;
  truncated: boolean;
} {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const TEXT_TYPES = ['text', 'search', 'email', 'tel', 'url', 'number', ''];
  const DATE_TYPES = ['date', 'month', 'week', 'time', 'datetime-local'];
  const CUSTOM_ROLES = ['combobox', 'listbox', 'checkbox', 'switch', 'radio', 'slider'];
  /** Elements whose text is not prose around a control: values, code, other options. */
  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'TEMPLATE',
    'NOSCRIPT',
    'SELECT',
    'DATALIST',
    'TEXTAREA',
  ]);
  /** Characters of text kept before and after a control. */
  const SIDE = 600;
  const destructive = new RegExp(args.destructive, 'i');
  const nearCaptcha = (el: Element): boolean => {
    try {
      return !!el.closest(args.captcha) || !!el.closest('form')?.querySelector(args.captcha);
    } catch {
      return true;
    }
  };
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const roots = (args.within ?? [])
    .map((sel) => {
      try {
        return document.querySelector(sel);
      } catch {
        return null;
      }
    })
    .filter((el): el is Element => el !== null);
  // The content a state revealed is gone: read nothing rather than the whole page.
  if (args.within && roots.length === 0) {
    return { inputs: [], custom: [], skipped: [], hidden: 0, truncated: false };
  }
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const textOf = (el: Element | null | undefined, max: number): string =>
    el ? clean((el as HTMLElement).innerText ?? el.textContent).slice(0, max) : '';
  const byIds = (el: Element, attr: string, max: number): string =>
    (el.getAttribute(attr) ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => textOf(document.getElementById(id), max))
      .join(' ');
  const roleOf = (el: Element): string =>
    (el.getAttribute('role') ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const labelsOf = (el: Element): HTMLLabelElement[] =>
    el instanceof HTMLInputElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLTextAreaElement
      ? Array.from(el.labels ?? [])
      : [];
  /** Visible text inside `el`, leaving out parts hidden from assistive technology. */
  const contentText = (el: Element): string => {
    const out: string[] = [];
    const walk = (node: Node): void => {
      if (node.nodeType === Node.TEXT_NODE) out.push(node.textContent ?? '');
      if (!(node instanceof Element)) return;
      if (node.getAttribute('aria-hidden') === 'true' || !visible(node)) return;
      for (const child of Array.from(node.childNodes)) walk(child);
    };
    for (const child of Array.from(el.childNodes)) walk(child);
    return clean(out.join(' ')).slice(0, 120);
  };
  const nameOf = (el: Element, fromContent: boolean): string => {
    const aria = clean(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = clean(byIds(el, 'aria-labelledby', 120));
    if (by) return by;
    const labels = clean(
      labelsOf(el)
        .map((l) => textOf(l, 120))
        .join(' '),
    );
    return (
      labels ||
      clean(el.getAttribute('title')) ||
      clean(el.getAttribute('name')) ||
      (fromContent ? contentText(el) : '')
    );
  };
  /** Hidden from everyone: `aria-hidden`, `display: none`, `visibility: hidden`. */
  const unread = (el: Element): boolean =>
    el.getAttribute('aria-hidden') === 'true' ||
    (typeof el.checkVisibility === 'function'
      ? !el.checkVisibility({ visibilityProperty: true })
      : getComputedStyle(el).display === 'none');
  /** Names of icons inside `el`: an image's alt, an ARIA image's label. `innerText` leaves them out. */
  const iconNames = (el: Element): string =>
    Array.from(el.querySelectorAll('img[alt], [role~="img"][aria-label]'))
      .filter((icon) => !unread(icon))
      .map((icon) =>
        clean(icon instanceof HTMLImageElement ? icon.alt : icon.getAttribute('aria-label')),
      )
      .filter(Boolean)
      .join(' ')
      .slice(0, 200);
  /**
   * Text before and after `el` in reading order (DOM order) inside `box`. Visually hidden text
   * counts (screen readers read it); text hidden from everyone doesn't. An image's alt and an ARIA
   * image's label count as text (an "opens in a new window" icon).
   */
  const aroundText = (el: Element, box: Element): { before: string; after: string } => {
    const before: string[] = [];
    const after: string[] = [];
    let passed = false;
    let afterLength = 0;
    let nodes = 0;
    const add = (t: string): boolean => {
      if (!passed) {
        before.push(t);
        return true;
      }
      after.push(t);
      afterLength += t.length;
      return afterLength < SIDE;
    };
    const walk = (node: Node): boolean => {
      if (++nodes > 3_000) return false;
      if (node === el) {
        passed = true; // the control's own content is not text around it
        return true;
      }
      if (node.nodeType === Node.TEXT_NODE) return add(node.textContent ?? '');
      if (!(node instanceof Element)) return true;
      if (SKIP_TAGS.has(node.tagName) || unread(node)) return true;
      const icon =
        node instanceof HTMLImageElement
          ? node.alt
          : node.matches('[role~="img"]')
            ? (node.getAttribute('aria-label') ?? '')
            : '';
      if (icon && !add(` ${icon} `)) return false;
      if (node.matches('[role~="img"]')) return true;
      for (const child of Array.from(node.childNodes)) if (!walk(child)) return false;
      return true;
    };
    walk(box);
    return {
      before: clean(before.join(' ')).slice(-SIDE),
      after: clean(after.join(' ')).slice(0, SIDE),
    };
  };
  const noticeOf = (el: Element): NoticePart[] => {
    const parts: NoticePart[] = [];
    const push = (source: NoticePart['source'], text: string) => {
      if (text) parts.push({ source, text });
    };
    // A label's icon names are part of it ("Show the map" + an "opens in a new window" icon).
    for (const l of labelsOf(el)) push('label', clean(`${textOf(l, 300)} ${iconNames(l)}`));
    push('label', clean(byIds(el, 'aria-labelledby', 300)));
    push('label', clean(el.getAttribute('aria-label')));
    push('description', clean(byIds(el, 'aria-describedby', 300)));
    push('description', clean(byIds(el, 'aria-details', 300)));
    push('title', clean(el.getAttribute('title')));
    push('legend', textOf(el.closest('fieldset')?.querySelector('legend'), 200));
    const group = el.parentElement?.closest('[role~="radiogroup"], [role~="group"]');
    if (group) {
      push('group', clean(group.getAttribute('aria-label')));
      push('group', clean(byIds(group, 'aria-labelledby', 200)));
    }
    // The surrounding form, or the nearest container with some text.
    const form = (el as HTMLInputElement).form ?? el.closest('form');
    let box: Element | null = form ?? el.parentElement;
    for (let i = 0; !form && box && i < 3 && textOf(box, 40).length < 40; i++) {
      box = box.parentElement;
    }
    // An introduction just before a form is read before the form's controls.
    const intro = form?.previousElementSibling;
    if (intro && !unread(intro) && !intro.matches('form')) push('before', textOf(intro, 300));
    if (box) {
      const { before, after } = aroundText(el, box);
      push('before', before);
      push('after', after);
    }
    return parts;
  };
  /** The control with its label and nearby text, small enough for an evidence crop. */
  const aroundOf = (el: Element): string | null => {
    let best: Element | null = null;
    let node = el.parentElement;
    for (let i = 0; node && node !== document.body && i < 4; i++, node = node.parentElement) {
      const r = node.getBoundingClientRect();
      if (r.height > 320 || r.width > 1_000) break;
      best = node;
    }
    return best ? H.selector(best) : null;
  };
  /** Inside content that is hidden as a whole (a closed dialog or panel), not hidden itself. */
  const inHiddenContent = (el: Element): boolean => {
    if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
    if (el.matches(':disabled')) return false;
    const parent = el.parentElement;
    return (
      !!parent &&
      (typeof parent.checkVisibility === 'function'
        ? !parent.checkVisibility()
        : parent.getClientRects().length === 0)
    );
  };
  const usable = (el: Element, custom: boolean): boolean =>
    !el.matches(':disabled') &&
    !((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.readOnly) &&
    !(
      custom &&
      (el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-readonly') === 'true')
    ) &&
    !el.closest('[inert], [aria-hidden="true"]') &&
    visible(el);
  const focusable = (el: Element): boolean =>
    el.hasAttribute('tabindex') ? (el as HTMLElement).tabIndex >= 0 : H.isFocusable(el);
  const num = (s: string | null): number | null => {
    if (s === null || s.trim() === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  const inputs: (InputCandidate & { order: number })[] = [];
  const custom: CustomControlRaw[] = [];
  const skipped: { selector: string; name: string }[] = [];
  const radioGroups = new Set<string>();
  const all = document.querySelectorAll(
    'select, input, textarea, ' + CUSTOM_ROLES.map((r) => `[role~="${r}"]`).join(', '),
  );
  const rawOf = (
    el: Element,
    order: number,
    notice: NoticePart[],
    around: string | null,
    role: CustomRole,
    over: Partial<CustomControlRaw>,
  ): CustomControlRaw => ({
    order,
    selector: H.selector(el),
    role,
    native: false,
    focusSelector: focusable(el) ? H.selector(el) : null,
    name: '',
    notice,
    around,
    editable: false,
    hasPopup: el.getAttribute('aria-haspopup'),
    multiselectable: el.getAttribute('aria-multiselectable') === 'true',
    checked: el.getAttribute('aria-checked'),
    valueNow: null,
    valueMin: null,
    valueMax: null,
    options: [],
    ...over,
  });
  let order = 0;
  let hidden = 0;
  let truncated = false;
  for (const el of Array.from(all)) {
    if (roots.length && !roots.some((r) => r.contains(el))) continue;
    if (inputs.length + custom.length >= args.max) {
      truncated = true;
      break;
    }
    order++;
    const nativeControl =
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement;
    const role = roleOf(el);
    if (!nativeControl && !CUSTOM_ROLES.includes(role)) continue;
    if (!visible(el)) {
      if (inHiddenContent(el)) hidden++;
      continue;
    }
    if (!usable(el, !nativeControl)) continue;
    if (nearCaptcha(el)) continue;
    const name = nameOf(el, !nativeControl && role !== 'listbox' && role !== 'combobox');
    const selector = H.selector(el);
    if (destructive.test(name)) {
      skipped.push({ selector, name });
      continue;
    }
    const notice = noticeOf(el);
    const around = aroundOf(el);
    const base = { order, selector, name, notice, ...(around ? { around } : {}) };
    if (el instanceof HTMLSelectElement && el.multiple) {
      // One more option on top of the chosen ones: what ticking an option in the list does.
      const option = Array.from(el.options).find(
        (o) => !o.selected && !o.disabled && o.value !== '' && !destructive.test(o.text),
      );
      if (!option) continue;
      const chosen = Array.from(el.selectedOptions).map((o) => o.value);
      inputs.push({
        ...base,
        kind: 'select',
        multiple: true,
        value: option.value,
        valueLabel: clean(option.text),
        values: [...chosen, option.value],
      });
      continue;
    }
    if (el instanceof HTMLSelectElement) {
      const option = Array.from(el.options).find(
        (o) => !o.selected && !o.disabled && o.value !== '' && !destructive.test(o.text),
      );
      if (!option) continue;
      // What Down Arrow selects while the list is closed: the options after the selected one.
      const following = Array.from(el.options)
        .slice(el.selectedIndex + 1, el.selectedIndex + 21)
        .map((o) => ({ value: o.value, text: clean(o.text), disabled: o.disabled }));
      inputs.push({
        ...base,
        kind: 'select',
        value: option.value,
        valueLabel: clean(option.text),
        following,
      });
      continue;
    }
    if (el instanceof HTMLTextAreaElement) {
      inputs.push({ ...base, kind: 'text', value: 'test', valueLabel: 'test' });
      continue;
    }
    if (el instanceof HTMLInputElement) {
      const type = el.type.toLowerCase();
      if (
        role === 'combobox' &&
        TEXT_TYPES.includes(el.getAttribute('type') === null ? '' : type)
      ) {
        custom.push(
          rawOf(el, order, notice, around, 'combobox', {
            native: true,
            name,
            focusSelector: selector,
            editable: true,
          }),
        );
      } else if (DATE_TYPES.includes(type)) {
        inputs.push({
          ...base,
          kind: 'date',
          value: '',
          valueLabel: '',
          dateField: { type, empty: el.value === '' },
        });
      } else if (type === 'range') {
        custom.push(
          rawOf(el, order, notice, around, 'slider', {
            native: true,
            name,
            focusSelector: selector,
            valueNow: num(el.value),
            valueMin: num(el.min) ?? 0,
            valueMax: num(el.max) ?? 100,
          }),
        );
      } else if (type === 'checkbox') {
        const kind = role === 'switch' ? 'switch' : 'checkbox';
        inputs.push({ ...base, kind, value: '', valueLabel: '' });
      } else if (type === 'radio') {
        const group = `${el.form ? H.selector(el.form) : ''}|${el.name || selector}`;
        if (el.checked || radioGroups.has(group)) continue;
        radioGroups.add(group);
        inputs.push({ ...base, kind: 'radio', value: '', valueLabel: '' });
      } else if (TEXT_TYPES.includes(el.getAttribute('type') === null ? '' : type)) {
        const pattern = el.getAttribute('pattern') ?? '';
        const numeric =
          type === 'tel' ||
          type === 'number' ||
          el.inputMode === 'numeric' ||
          /\\d|\[0-9\]/.test(pattern);
        const max = el.maxLength > 0 && el.maxLength <= 12 ? el.maxLength : 0;
        let value =
          type === 'email'
            ? 'test@example.com'
            : type === 'url'
              ? 'https://example.com'
              : type === 'number'
                ? (el.min || '5').toString()
                : numeric
                  ? '5551234567'
                  : 'test';
        // A field that acts when it is full (auto-submit, auto-advance) is filled to its maxlength.
        if (max) value = (numeric ? '1234567890ab' : 'abcdefghijkl').slice(0, max);
        inputs.push({ ...base, kind: 'text', value, valueLabel: value });
      }
      continue;
    }
    // Custom controls built with ARIA roles.
    if (role === 'combobox') {
      // ARIA 1.1 wraps the text field in the element with the role.
      const field = el.querySelector('input, textarea');
      const target = field && visible(field) ? field : el;
      custom.push(
        rawOf(el, order, notice, around, 'combobox', {
          name,
          focusSelector: focusable(target) ? H.selector(target) : null,
          editable: target !== el || (el as HTMLElement).isContentEditable,
        }),
      );
    } else if (role === 'listbox') {
      // A combobox's popup is probed through its combobox.
      const id = el.id;
      const popupOf =
        el.closest('[role~="combobox"]') ||
        (id &&
          document.querySelector(
            `[aria-controls~="${H.escape(id)}"], [aria-owns~="${H.escape(id)}"]`,
          ));
      if (popupOf) continue;
      const options = Array.from(el.querySelectorAll('[role~="option"]')).filter(visible);
      const roving = options.find((o) => o.hasAttribute('tabindex') && focusable(o));
      custom.push(
        rawOf(el, order, notice, around, 'listbox', {
          name,
          focusSelector: focusable(el) ? selector : roving ? H.selector(roving) : null,
          options: options.map((o) => ({
            selector: H.selector(o),
            text: textOf(o, 120),
            selected: o.getAttribute('aria-selected') === 'true',
            disabled: o.getAttribute('aria-disabled') === 'true',
          })),
        }),
      );
    } else if (role === 'radio') {
      const container = el.closest('[role~="radiogroup"]') ?? el.parentElement;
      const group = container ? H.selector(container) : selector;
      if (el.getAttribute('aria-checked') === 'true' || radioGroups.has(group)) continue;
      radioGroups.add(group);
      custom.push(rawOf(el, order, notice, around, 'radio', { name }));
    } else if (role === 'slider') {
      custom.push(
        rawOf(el, order, notice, around, 'slider', {
          name,
          valueNow: num(el.getAttribute('aria-valuenow')),
          valueMin: num(el.getAttribute('aria-valuemin')),
          valueMax: num(el.getAttribute('aria-valuemax')),
        }),
      );
    } else if (role === 'checkbox' || role === 'switch') {
      custom.push(rawOf(el, order, notice, around, role, { name }));
    }
  }
  return { inputs, custom, skipped, hidden, truncated };
}

/**
 * For each candidate control (from `collectCandidates`), whether the content it controls
 * (`aria-controls`, `popovertarget`, a summary's `<details>`) holds a form control that is hidden
 * now. Self-contained: runs in the page.
 */
export function openersOfHiddenInputs(
  candidates: { selector: string; reason: string; controls?: string; popovertarget?: string }[],
): boolean[] {
  const CONTROLS =
    'select, input:not([type="hidden"]), textarea, [role~="combobox"], [role~="listbox"], ' +
    '[role~="checkbox"], [role~="switch"], [role~="radio"], [role~="slider"]';
  const shown = (el: Element): boolean =>
    typeof el.checkVisibility === 'function'
      ? el.checkVisibility()
      : el.getClientRects().length > 0;
  const regionOf = (c: (typeof candidates)[number]): Element | null => {
    for (const id of [c.controls, c.popovertarget]) {
      for (const one of (id ?? '').split(/\s+/).filter(Boolean)) {
        const el = document.getElementById(one);
        if (el) return el;
      }
    }
    if (c.reason !== 'summary') return null;
    try {
      return document.querySelector(c.selector)?.closest('details') ?? null;
    } catch {
      return null;
    }
  };
  return candidates.map((c) => {
    const region = regionOf(c);
    return (
      !!region &&
      Array.from(region.querySelectorAll(CONTROLS)).some(
        (el) => !el.matches(':disabled') && !shown(el),
      )
    );
  });
}

export interface InputRecorderLog {
  submitted: string[];
  opened: string[];
  modalsOpened: string[];
  hrefChanged: string | null;
  focusMovedTo: string | null;
  /** Focus is on the control, inside it, or in its own popup or radio group. */
  focusKept: boolean;
  /** The element passed to `watch()` received focus since then. */
  gotFocus: boolean;
  /** The control is still shown (false when it was removed or its dialog or panel closed). */
  controlShown: boolean;
}

declare global {
  interface Window {
    __ca11yInputRecorder?: {
      read(control: string): InputRecorderLog;
      reset(): void;
      watch(target: string): void;
    };
  }
}

/**
 * Records submits, `window.open()` calls (answered with `null`: no window opens), modals and
 * history-API URL changes, and whether the element passed to `watch()` received focus.
 * Self-contained: runs in the page. `window.open` is replaced only when `replaceOpen` is true: a
 * page that declares its own global `open` keeps it, and calling it opens no window (#583).
 */
export function installInputRecorder(replaceOpen: boolean): void {
  if (window.__ca11yInputRecorder) return;
  const H = window.__clearA11y as PageHelpers;
  const modals = (): Set<Element> =>
    new Set(
      Array.from(document.querySelectorAll('dialog, [aria-modal="true"]')).filter((d) => {
        if (d.tagName === 'DIALOG' && !d.matches(':modal')) return false;
        return H.isVisible(d);
      }),
    );
  let before = modals();
  let href = location.href.split('#')[0];
  let submitted: string[] = [];
  let opened: string[] = [];
  let watched: Element | null = null;
  let gotFocus = false;
  // Capture phase: runs before the page's own focus handlers, which may move focus straight on.
  document.addEventListener(
    'focus',
    (e) => {
      if (watched && e.composedPath().includes(watched)) gotFocus = true;
    },
    true,
  );
  document.addEventListener(
    'submit',
    (e) => {
      if (e.target instanceof Element) submitted.push(H.selector(e.target));
    },
    true,
  );
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
    submitted.push(H.selector(this));
    submit.call(this); // the route guard keeps the request from leaving the browser
  };
  if (replaceOpen) {
    const recorder = function (url?: string | URL): WindowProxy | null {
      opened.push(url === undefined ? '' : String(url));
      return null;
    };
    Object.defineProperty(recorder, '__ca11yOpenStub', { value: true });
    window.open = recorder;
  }
  window.__ca11yInputRecorder = {
    reset() {
      before = modals();
      href = location.href.split('#')[0];
      submitted = [];
      opened = [];
    },
    watch(target: string) {
      watched = document.querySelector(target);
      gotFocus = false;
    },
    read(control: string): InputRecorderLog {
      const el = document.querySelector(control);
      let active: Element | null = document.activeElement;
      while (active && active.shadowRoot && active.shadowRoot.activeElement) {
        active = active.shadowRoot.activeElement;
      }
      const onPage = active && active !== document.body && active !== document.documentElement;
      const refs = (node: Element, attr: string): Element[] =>
        (node.getAttribute(attr) ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id))
          .filter((x): x is HTMLElement => x !== null);
      const radioGroup = (node: Element): Element | null =>
        node.closest('[role~="radiogroup"]') ?? node.parentElement;
      const isRelated = (node: Element, act: Element): boolean =>
        node === act ||
        node.contains(act) ||
        act.contains(node) ||
        // Clicking a label focuses its control; a radio group may move focus inside the group.
        Array.from((node as HTMLInputElement).labels ?? []).some((l) => l.contains(act)) ||
        (node instanceof HTMLInputElement &&
          act instanceof HTMLInputElement &&
          node.type === 'radio' &&
          act.type === 'radio' &&
          act.name === node.name) ||
        (node.matches('[role~="radio"]') &&
          act.matches('[role~="radio"]') &&
          radioGroup(node) === radioGroup(act)) ||
        // A combobox or custom select may move focus into its own popup.
        [...refs(node, 'aria-controls'), ...refs(node, 'aria-owns')].some((p) => p.contains(act)) ||
        (node.matches('[role~="combobox"]') && act.closest('[role~="listbox"]') !== null);
      const related = !el || !active || isRelated(el, active);
      const now = location.href.split('#')[0];
      return {
        submitted,
        opened,
        modalsOpened: Array.from(modals())
          .filter((d) => !before.has(d))
          .map((d) => H.selector(d)),
        hrefChanged: now !== href ? (now ?? null) : null,
        focusMovedTo: onPage && !related && active ? H.selector(active) : null,
        focusKept: !!el && !!active && !!onPage && isRelated(el, active),
        gotFocus,
        controlShown: !!el && el.isConnected && H.isVisible(el),
      };
    },
  };
}

function readRecorder(control: string): InputRecorderLog | null {
  return window.__ca11yInputRecorder?.read(control) ?? null;
}

/**
 * True when the recorder (or the request and popup listeners) saw a change of context: a submit, a
 * navigation, a window, a modal or moved focus. Null (the recorder is gone: the page is loading)
 * counts as one. Pure.
 */
export function changedContext(
  log: InputRecorderLog | null,
  navigations: readonly string[],
  popups: readonly string[],
): boolean {
  return (
    !log ||
    navigations.length > 0 ||
    popups.length > 0 ||
    log.submitted.length > 0 ||
    log.opened.length > 0 ||
    log.modalsOpened.length > 0 ||
    log.hrefChanged !== null ||
    log.focusMovedTo !== null
  );
}

function watchFocus(target: string): void {
  window.__ca11yInputRecorder?.watch(target);
}

function resetRecorder(): void {
  window.__ca11yInputRecorder?.reset();
}

function blurActive(): void {
  (document.activeElement as HTMLElement | null)?.blur?.();
}

/**
 * Text of the option a combobox has made active (through `aria-activedescendant` on the field or
 * the combobox, or by moving focus onto the option), or null when no visible option is active.
 * Self-contained: runs in the page.
 */
export function activeOptionOf(args: { control: string; focus: string }): string | null {
  const H = window.__clearA11y as PageHelpers;
  const isOption = (el: Element | null): el is Element =>
    !!el && el.matches('[role~="option"]') && H.isVisible(el);
  const textOf = (el: Element): string =>
    ((el as HTMLElement).innerText ?? el.textContent ?? el.getAttribute('aria-label') ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
  for (const selector of [args.focus, args.control]) {
    const id = document.querySelector(selector)?.getAttribute('aria-activedescendant');
    const ref = id ? document.getElementById(id) : null;
    if (isOption(ref)) return textOf(ref);
  }
  const active = H.deepActive();
  return isOption(active) ? textOf(active) : null;
}

/** What changing one control did, plus what the probe chose and pressed (for the evidence). */
export type InputProbeResult = InputChangeObservation & {
  /** combobox: the text of the option chosen with Enter. */
  chosen?: string;
  /** select: the option Down Arrow selected, when that one press already changed the context. */
  selected?: { value: string; label: string };
  /** Keys pressed after focusing the control, in order. */
  keys?: string[];
  /** date: the value the keys left in the field. */
  typed?: string;
};

/**
 * Changes one control on the current (freshly loaded, route-guarded) page and records what
 * happened. A select first gets one Down Arrow while it is closed, when the option it lands on is
 * safe (`input.arrow`): that is what a keyboard user presses first, and in Chrome and Firefox on
 * Windows and Linux it already changes the value. When that press changed the context, it is the
 * finding; otherwise the select gets another option the usual way (a multi-select gets one more
 * option on top of the chosen ones); checkboxes, switches and radio buttons (native or ARIA)
 * are clicked; a date or time field gets Up Arrow on each of its parts (one press when it has a
 * value), then is blurred like a text field; text is typed (the field is filled to its maxlength when it has a short one), focus
 * is read while it is still in the field, then the field is blurred so `change` fires. A slider or
 * listbox gets one arrow key (a listbox nothing in which takes focus gets a click on an option). A
 * combobox gets Down Arrow twice (open the list, move to an option), then Enter when an option is
 * active, its text is not destructive and the arrow keys alone changed nothing; an editable
 * combobox that showed no option is typed into like a text field. Opening the list and showing
 * suggestions are not changes of context: only what follows the change is recorded as one.
 * Returns null when the control could not be changed, or when focusing it already moved focus away
 * or loaded the page (`skipAfterFocus`: SC 3.2.1, not 3.2.2).
 */
export async function probeInput(
  page: Page,
  url: string,
  input: InputCandidate,
  opts: Pick<StatesOptions, 'candidateTimeoutMs' | 'settleMs' | 'maxElements'>,
): Promise<InputProbeResult | null> {
  const timeout = opts.candidateTimeoutMs;
  const navigations: string[] = [];
  const popups: string[] = [];
  type Request = ReturnType<Parameters<Parameters<Page['route']>[1]>[0]['request']>;
  const onRequest = (req: Request) => {
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    if (req.isNavigationRequest() && mainFrame && !sameDocument(req.url(), url)) {
      navigations.push(req.url());
    }
  };
  const onPopup = (popup: Page) => {
    popups.push(popup.url());
    void popup.close().catch(() => undefined);
  };
  await page.evaluate(installInputRecorder, await openIsReplaceable(page));
  const before = await snapshot(page, opts.maxElements);
  page.on('request', onRequest);
  page.on('popup', onPopup);
  try {
    const control = page.locator(input.selector).first();
    const focusTarget = input.focusSelector ?? input.selector;
    // Set inside `type` (a closure), so kept in an object rather than narrowed locals.
    const typing: { done: boolean; focusMovedTo: string | null } = {
      done: false,
      focusMovedTo: null,
    };
    let chosen: string | undefined;
    let selected: { value: string; label: string } | undefined;
    let acceptedSuggestion = false;
    const pressed: string[] = [];
    const press = async (key: string): Promise<void> => {
      await page.keyboard.press(key);
      pressed.push(key);
    };
    let typed: string | undefined;
    /** Reads where focus is while it may still be in the field, then leaves it so `change` fires. */
    const leave = async (): Promise<void> => {
      typing.done = true;
      typing.focusMovedTo =
        (await page.evaluate(readRecorder, input.selector))?.focusMovedTo ?? null;
      if (!typing.focusMovedTo) await page.evaluate(blurActive);
    };
    const type = async (value: string): Promise<void> => {
      const field = page.locator(focusTarget).first();
      await field.pressSequentially(value, { timeout });
      await leave();
    };
    try {
      await page.evaluate(watchFocus, focusTarget);
      await page.locator(focusTarget).first().focus({ timeout });
      // What focusing alone does is SC 3.2.1 (engine-keyboard); only the change counts here. A
      // control that lost focus (or loaded the page) on focus is skipped: the keys would go
      // elsewhere and the value never really changes. Other changes focusing made are cleared.
      // A handler that moves focus on a later timer is caught after the change, by the
      // focus-only pass (`probeFocusOnly`), which keeps this first look short.
      await page.waitForTimeout(50);
      const onFocus = await page.evaluate(readRecorder, input.selector).catch(() => null);
      if (skipAfterFocus(onFocus) !== null) return null;
      await page.evaluate(resetRecorder);
      navigations.length = 0;
      popups.length = 0;
      switch (input.kind) {
        case 'select': {
          if (input.arrow) {
            await press('ArrowDown');
            await page.waitForTimeout(50);
            const log = await page.evaluate(readRecorder, input.selector).catch(() => null);
            if (changedContext(log, navigations, popups)) {
              selected = input.arrow;
              break;
            }
            // Down Arrow alone changed nothing that counts (or opened the list): choose an option.
            pressed.length = 0;
          }
          await control.selectOption(input.values ?? input.value, { timeout });
          break;
        }
        case 'text':
          await type(input.value);
          break;
        case 'date':
          // Up Arrow steps the part of the field that has focus; Right Arrow moves to the next part.
          for (const key of input.keys ?? []) await press(key);
          typed = await control.inputValue({ timeout }).catch(() => undefined);
          await leave();
          break;
        case 'slider':
          for (const key of input.keys ?? []) await press(key);
          break;
        case 'listbox':
          if (input.clickSelector)
            await page.locator(input.clickSelector).first().click({ timeout });
          else for (const key of input.keys ?? []) await press(key);
          break;
        case 'combobox': {
          for (const key of input.keys ?? []) {
            await press(key);
            await page.waitForTimeout(50);
          }
          // Moving through the options is the change of setting. When that alone changed the
          // context, Enter is not pressed: the finding is about the arrow keys.
          const moved = await page.evaluate(readRecorder, input.selector).catch(() => null);
          if (changedContext(moved, navigations, popups)) break;
          const option = await page.evaluate(activeOptionOf, {
            control: input.selector,
            focus: focusTarget,
          });
          if (option !== null) {
            if (isDestructiveName(option)) return null;
            chosen = option;
            await press('Enter');
            acceptedSuggestion = input.editable === true;
          } else if (input.editable) {
            await type('test');
          }
          break;
        }
        default:
          await control.click({ timeout });
      }
    } catch {
      return null;
    }
    const extra = {
      ...(chosen !== undefined ? { chosen } : {}),
      ...(selected ? { selected } : {}),
      ...(pressed.length ? { keys: pressed } : {}),
      ...(typed ? { typed } : {}),
      ...(acceptedSuggestion ? { acceptedSuggestion } : {}),
    };
    if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
    const log = await page.evaluate(readRecorder, input.selector).catch(() => null);
    if (!log) {
      // The recorder is gone: the page reloaded itself (same URL) or is navigating.
      return {
        submitted: [],
        navigations: navigations.length ? navigations : [page.url()],
        windowsOpened: popups,
        modalsOpened: [],
        focusMovedTo: null,
        visibleBefore: before.visible.length,
        visibleRemoved: 0,
        warned: false,
        ...extra,
      };
    }
    const after = await snapshot(page, opts.maxElements);
    const diff = visibleSetDiff(before.visible, after.visible);
    return {
      submitted: log.submitted,
      navigations: [...navigations, ...(log.hrefChanged ? [log.hrefChanged] : [])],
      windowsOpened: [...log.opened, ...popups],
      modalsOpened: log.modalsOpened,
      focusMovedTo: typing.done ? typing.focusMovedTo : log.focusMovedTo,
      ...(log.controlShown ? {} : { controlHidden: true }),
      visibleBefore: before.visible.length,
      visibleRemoved: diff.removed.length,
      warned: false,
      ...extra,
    };
  } finally {
    page.off('request', onRequest);
    page.off('popup', onPopup);
  }
}

/**
 * The focus-only pass (#397): on the current fresh, route-guarded page, focuses the control (or the
 * element the probe focuses for it) and changes nothing. Looks at where focus is every
 * `FOCUS_ONLY_POLL_MS` and stops at the first move, or after `waitMs`. A focus handler that moves
 * focus on a timer later than `probeInput`'s 50 ms look shows up here. Returns what the recorder
 * saw; null when it is gone (focusing loaded the page).
 */
export async function probeFocusOnly(
  page: Page,
  input: Pick<InputCandidate, 'selector' | 'focusSelector'>,
  opts: Pick<StatesOptions, 'candidateTimeoutMs'>,
  waitMs = FOCUS_ONLY_WAIT_MS,
): Promise<AfterFocus | null> {
  const focusTarget = input.focusSelector ?? input.selector;
  await page.evaluate(installInputRecorder, await openIsReplaceable(page));
  await page.evaluate(watchFocus, focusTarget);
  await page.locator(focusTarget).first().focus({ timeout: opts.candidateTimeoutMs });
  const deadline = Date.now() + waitMs;
  for (;;) {
    await page.waitForTimeout(FOCUS_ONLY_POLL_MS);
    const seen = await page.evaluate(readRecorder, input.selector).catch(() => null);
    if (focusOnlySettled(seen) || Date.now() >= deadline) return seen;
  }
}

/** Text people meet before the control may announce the behaviour (G13). Pure. */
export function inputWarning(input: Pick<InputCandidate, 'notice'>): WarningCheck {
  return findWarning(input.notice);
}
