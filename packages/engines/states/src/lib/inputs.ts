import type { Page, PageHelpers } from '@clear-a11y/browser';
import {
  mayAnnounceChange,
  type InputChangeObservation,
} from '../rules/context-change-on-input.js';
import { snapshot } from './actions.js';
import type { CustomControlRaw, CustomRole, InputCandidate } from './custom-controls.js';
import type { StatesOptions } from './options.js';
import { isDestructiveName, sameDocument } from './safety.js';
import { visibleSetDiff } from './visible-set-diff.js';

export type { InputCandidate } from './custom-controls.js';

/**
 * Form controls worth changing, in DOM order, at most `max`. Native ones are decided here: single
 * selects (an option other than the current one), checkboxes and switches, one unchecked radio per
 * group, text-like inputs and text areas. Custom (ARIA) controls (comboboxes, listboxes,
 * checkboxes, switches, radio buttons, sliders) and native range inputs are only described here;
 * `planCustomControl` decides how to change them. Skips hidden, disabled, read-only and inert
 * controls and anything whose name or chosen option looks destructive. Self-contained: runs in the
 * page.
 */
export function collectInputs(args: { max: number; destructive: string }): {
  inputs: (InputCandidate & { order: number })[];
  custom: CustomControlRaw[];
  skipped: { selector: string; name: string }[];
} {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const TEXT_TYPES = ['text', 'search', 'email', 'tel', 'url', 'number', ''];
  const CUSTOM_ROLES = ['combobox', 'listbox', 'checkbox', 'switch', 'radio', 'slider'];
  const destructive = new RegExp(args.destructive, 'i');
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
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
  const contextOf = (el: Element): string => {
    const parts: string[] = [];
    for (const l of labelsOf(el)) parts.push(textOf(l, 300));
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-details']) {
      parts.push(byIds(el, attr, 300));
    }
    parts.push(clean(el.getAttribute('title')));
    parts.push(textOf(el.closest('fieldset')?.querySelector('legend'), 200));
    const group = el.parentElement?.closest('[role~="radiogroup"], [role~="group"]');
    if (group) {
      parts.push(clean(group.getAttribute('aria-label')), byIds(group, 'aria-labelledby', 200));
    }
    // The surrounding form, or the nearest container with some text.
    const form = (el as HTMLInputElement).form ?? el.closest('form');
    let box: Element | null = form ?? el.parentElement;
    for (let i = 0; !form && box && i < 3 && textOf(box, 40).length < 40; i++) {
      box = box.parentElement;
    }
    parts.push(textOf(box, 800));
    return parts.filter(Boolean).join(' | ');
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
    role: CustomRole,
    over: Partial<CustomControlRaw>,
  ): CustomControlRaw => ({
    order,
    selector: H.selector(el),
    role,
    native: false,
    focusSelector: focusable(el) ? H.selector(el) : null,
    name: '',
    context: contextOf(el),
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
  for (const el of Array.from(all)) {
    if (inputs.length + custom.length >= args.max) break;
    order++;
    const nativeControl =
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement;
    const role = roleOf(el);
    if (!nativeControl && !CUSTOM_ROLES.includes(role)) continue;
    if (!usable(el, !nativeControl)) continue;
    const name = nameOf(el, !nativeControl && role !== 'listbox' && role !== 'combobox');
    const selector = H.selector(el);
    if (destructive.test(name)) {
      skipped.push({ selector, name });
      continue;
    }
    const base = { order, selector, name, context: contextOf(el) };
    if (el instanceof HTMLSelectElement) {
      if (el.multiple) continue;
      const option = Array.from(el.options).find(
        (o) => !o.selected && !o.disabled && o.value !== '' && !destructive.test(o.text),
      );
      if (!option) continue;
      inputs.push({ ...base, kind: 'select', value: option.value, valueLabel: clean(option.text) });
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
          rawOf(el, order, 'combobox', {
            native: true,
            name,
            focusSelector: selector,
            editable: true,
          }),
        );
      } else if (type === 'range') {
        custom.push(
          rawOf(el, order, 'slider', {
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
        rawOf(el, order, 'combobox', {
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
            `[aria-controls~="${CSS.escape(id)}"], [aria-owns~="${CSS.escape(id)}"]`,
          ));
      if (popupOf) continue;
      const options = Array.from(el.querySelectorAll('[role~="option"]')).filter(visible);
      const roving = options.find((o) => o.hasAttribute('tabindex') && focusable(o));
      custom.push(
        rawOf(el, order, 'listbox', {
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
      custom.push(rawOf(el, order, 'radio', { name }));
    } else if (role === 'slider') {
      custom.push(
        rawOf(el, order, 'slider', {
          name,
          valueNow: num(el.getAttribute('aria-valuenow')),
          valueMin: num(el.getAttribute('aria-valuemin')),
          valueMax: num(el.getAttribute('aria-valuemax')),
        }),
      );
    } else if (role === 'checkbox' || role === 'switch') {
      custom.push(rawOf(el, order, role, { name }));
    }
  }
  return { inputs, custom, skipped };
}

interface InputRecorderLog {
  submitted: string[];
  opened: string[];
  modalsOpened: string[];
  hrefChanged: string | null;
  focusMovedTo: string | null;
  /** The control is still shown (false when it was removed or its dialog or panel closed). */
  controlShown: boolean;
}

declare global {
  interface Window {
    __ca11yInputRecorder?: { read(control: string): InputRecorderLog; reset(): void };
  }
}

/**
 * Records submits, `window.open()` calls (answered with `null`: no window opens), modals and
 * history-API URL changes. Self-contained: runs in the page.
 */
export function installInputRecorder(): void {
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
  window.open = function (url?: string | URL): WindowProxy | null {
    opened.push(url === undefined ? '' : String(url));
    return null;
  };
  window.__ca11yInputRecorder = {
    reset() {
      before = modals();
      href = location.href.split('#')[0];
      submitted = [];
      opened = [];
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
      const related =
        !el ||
        !active ||
        el === active ||
        el.contains(active) ||
        active.contains(el) ||
        // Clicking a label focuses its control; a radio group may move focus inside the group.
        Array.from((el as HTMLInputElement).labels ?? []).some((l) => l.contains(active)) ||
        (el instanceof HTMLInputElement &&
          active instanceof HTMLInputElement &&
          el.type === 'radio' &&
          active.type === 'radio' &&
          active.name === el.name) ||
        (el.matches('[role~="radio"]') &&
          active.matches('[role~="radio"]') &&
          radioGroup(el) === radioGroup(active)) ||
        // A combobox or custom select may move focus into its own popup.
        [...refs(el, 'aria-controls'), ...refs(el, 'aria-owns')].some((p) => p.contains(active)) ||
        (el.matches('[role~="combobox"]') && active.closest('[role~="listbox"]') !== null);
      const now = location.href.split('#')[0];
      return {
        submitted,
        opened,
        modalsOpened: Array.from(modals())
          .filter((d) => !before.has(d))
          .map((d) => H.selector(d)),
        hrefChanged: now !== href ? (now ?? null) : null,
        focusMovedTo: onPage && !related && active ? H.selector(active) : null,
        controlShown: !!el && el.isConnected && H.isVisible(el),
      };
    },
  };
}

function readRecorder(control: string): InputRecorderLog | null {
  return window.__ca11yInputRecorder?.read(control) ?? null;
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
  /** Keys pressed after focusing the control, in order. */
  keys?: string[];
};

/**
 * Changes one control on the current (freshly loaded, route-guarded) page and records what
 * happened. A select gets another option; checkboxes, switches and radio buttons (native or ARIA)
 * are clicked; text is typed (the field is filled to its maxlength when it has a short one), focus
 * is read while it is still in the field, then the field is blurred so `change` fires. A slider or
 * listbox gets one arrow key (a listbox nothing in which takes focus gets a click on an option). A
 * combobox gets Down Arrow twice (open the list, move to an option), then Enter when an option is
 * active, its text is not destructive and the arrow keys alone changed nothing; an editable
 * combobox that showed no option is typed into like a text field. Opening the list and showing
 * suggestions are not changes of context: only what follows the change is recorded as one.
 * Returns null when the control could not be changed.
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
  await page.evaluate(installInputRecorder);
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
    let acceptedSuggestion = false;
    const pressed: string[] = [];
    const press = async (key: string): Promise<void> => {
      await page.keyboard.press(key);
      pressed.push(key);
    };
    const type = async (value: string): Promise<void> => {
      const field = page.locator(focusTarget).first();
      await field.pressSequentially(value, { timeout });
      typing.done = true;
      typing.focusMovedTo =
        (await page.evaluate(readRecorder, input.selector))?.focusMovedTo ?? null;
      if (!typing.focusMovedTo) await page.evaluate(blurActive);
    };
    try {
      await page.locator(focusTarget).first().focus({ timeout });
      // What focusing alone does is SC 3.2.1 (engine-keyboard); only the change counts here.
      await page.waitForTimeout(50);
      await page.evaluate(resetRecorder);
      navigations.length = 0;
      popups.length = 0;
      switch (input.kind) {
        case 'select':
          await control.selectOption(input.value, { timeout });
          break;
        case 'text':
          await type(input.value);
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
          if (
            !moved ||
            navigations.length ||
            popups.length ||
            moved.submitted.length ||
            moved.opened.length ||
            moved.modalsOpened.length ||
            moved.hrefChanged ||
            moved.focusMovedTo
          )
            break;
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
      ...(pressed.length ? { keys: pressed } : {}),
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

/** Visible text near the control may announce the behaviour. Pure. */
export function inputWarned(input: Pick<InputCandidate, 'context'>): boolean {
  return mayAnnounceChange(input.context);
}
