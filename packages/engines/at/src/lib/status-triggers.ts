import type { Page } from '@clear-a11y/browser';
import { isUnsafeToActivate, NEVER_PRESS_PATTERN, type Finding } from '@clear-a11y/core';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import type { AtConfig } from './config.js';
import { quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';
import { keepSafeToProbe, UNSAFE_CONTROL_NAME } from './safe-controls.js';
import { judgeStatusMessages, type StatusObservation } from './status-messages.js';

/** What the field probe needs from the Prober. */
export interface StatusFieldDriver extends ProbeDriver {
  readonly settings: Pick<AtConfig, 'probeFields'>;
  /** Marks the recorders with the control, performs the action, settles and reports. */
  act(
    selector: string,
    action: 'input' | 'change',
    focusFirst: boolean,
    listenLate: boolean,
    perform: () => Promise<void>,
  ): Promise<StatusObservation | undefined>;
}

/** A field whose update may show a status message. */
export interface StatusField {
  selector: string;
  /** `type`: type into it; `select`: choose another option; `check`: tick it or pick the radio. */
  kind: 'type' | 'select' | 'check';
  name: string;
  /** For `select`: the option to choose (`text`: its whole text, for the check in Node). */
  option?: { index: number; label: string; text?: string };
  /** Every string the in-page pattern tested (name, `name` attribute, id), uncut. */
  tested?: string[];
  radio?: boolean;
  /** For `type`: a number field, which gets `TYPED_NUMBER` instead of `TYPED_TEXT`. */
  number?: boolean;
  /** The ids the field names in `aria-controls`: content it reveals there is a disclosure. */
  controls?: string[];
  /** The field has `aria-expanded`: it says it shows and hides a section. */
  expands?: boolean;
}

/** Typed into search, filter, counted and number fields: short, and long enough for a search. */
export const TYPED_TEXT = 'abc';
/** Typed into number fields (a quantity). */
export const TYPED_NUMBER = '2';

/**
 * Runs in the page (needs the page helpers and the listener spy): visible, enabled fields where
 * typing or a change can show a status message, and that are safe to change (`isSafeToProbe`
 * pattern in `unsafe`):
 *
 * - search and filter text fields (type=search, role=searchbox, or a name, id or placeholder
 *   about search, filter, find, query or keyword), fields and text areas with a maxlength (a
 *   character count), and number fields (a quantity), with an input, key or change listener on
 *   the field or an ancestor (input and change listeners on the document or window count too:
 *   delegated handlers; key listeners there are usually shortcuts);
 * - single selects, checkboxes and unchecked radios (one per group) with a change, input or
 *   click listener.
 *
 * Fields in a form with a password, inside dialogs and composite widgets, and hidden or inert
 * ones are left out.
 */
export function listStatusFields(o: {
  max: number;
  unsafe: string;
  /** Pattern for the option a select would change to (the never-press list every engine shares). */
  unsafeOption?: string;
}): StatusField[] {
  const h = window.__clearA11y;
  const spy = window.__clearA11yListeners;
  if (!h) return [];
  const unsafe = new RegExp(o.unsafe, 'i');
  const unsafeOption = o.unsafeOption ? new RegExp(o.unsafeOption, 'i') : null;
  const SEARCHY = /search|filter|find|query|keyword/i;
  const COMPOSITE =
    'dialog, [role=dialog], [role=alertdialog], [role=menu], [role=menubar], [role=listbox], [role=tablist], [role=tree], [role=grid]';
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const has = (t: EventTarget, types: readonly string[]) =>
    (spy?.types(t) ?? []).some((x) => types.includes(x));
  const listens = (el: Element, own: readonly string[], delegated: readonly string[]) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (has(n, own)) return true;
    return has(document, delegated) || has(window, delegated);
  };
  const fullNameOf = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) =>
    clean(
      clean(
        Array.from(el.labels ?? [])
          .map((l) => l.textContent)
          .join(' '),
      ) ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title'),
    );

  const out: StatusField[] = [];
  const radioGroups = new Set<string>();
  const fields = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input, select, textarea',
    ),
  );
  for (const el of fields) {
    if (out.length >= o.max) break;
    if (el.disabled || (el as HTMLInputElement).readOnly) continue;
    if (!h.isVisible(el) || el.closest('[aria-hidden=true], [inert]') || el.closest(COMPOSITE))
      continue;
    if (el.form?.querySelector('input[type=password]')) continue;
    const fullName = fullNameOf(el);
    const name = fullName.slice(0, 80);
    const tested = [fullName, el.getAttribute('name') ?? '', el.id];
    const idents = `${name} ${el.getAttribute('name') ?? ''} ${el.id}`;
    if (unsafe.test(idents)) continue;
    const typing = ['input', 'keyup', 'keydown', 'keypress', 'change'];
    const changing = ['change', 'input', 'click'];
    const delegated = ['input', 'change'];
    let field: StatusField | undefined;
    if (el instanceof HTMLSelectElement) {
      if (el.multiple || !listens(el, changing, delegated)) continue;
      // Never an option that reads like it deletes or pays ("Delete all saved searches").
      const index = Array.from(el.options).findIndex(
        (opt, i) =>
          i !== el.selectedIndex &&
          !opt.disabled &&
          opt.value !== '' &&
          !unsafeOption?.test(`${opt.label} ${opt.text}`),
      );
      if (index < 0) continue;
      const text = clean(el.options[index]!.text);
      field = {
        selector: h.selector(el),
        kind: 'select',
        name,
        option: { index, label: text.slice(0, 60), text: `${el.options[index]!.label} ${text}` },
      };
    } else if (el instanceof HTMLTextAreaElement) {
      if (!el.hasAttribute('maxlength') && !SEARCHY.test(idents)) continue;
      if (!listens(el, typing, delegated)) continue;
      field = { selector: h.selector(el), kind: 'type', name };
    } else {
      const type = el.type;
      if (type === 'checkbox' || type === 'radio') {
        if (type === 'radio') {
          if (el.checked || (el.name && radioGroups.has(el.name))) continue;
          if (el.name) radioGroups.add(el.name);
        }
        if (!listens(el, changing, delegated)) continue;
        field = { selector: h.selector(el), kind: 'check', name, radio: type === 'radio' };
      } else {
        const searchy =
          type === 'search' ||
          el.getAttribute('role') === 'searchbox' ||
          (type === 'text' && (SEARCHY.test(`${idents} ${el.placeholder}`) || el.maxLength > 0));
        if (!searchy && type !== 'number') continue;
        if (!listens(el, typing, delegated)) continue;
        field = { selector: h.selector(el), kind: 'type', name, number: type === 'number' };
      }
    }
    const controls = clean(el.getAttribute('aria-controls')).split(' ').filter(Boolean);
    if (controls.length) field.controls = controls.slice(0, 8);
    if (el.hasAttribute('aria-expanded')) field.expands = true;
    field.tested = tested;
    out.push(field);
  }
  return out;
}

/**
 * The fields the page picked, read again in Node: every string the in-page pattern tested
 * (`isSafeToProbe`, engine-at's list) and, for a select, the option it would change to
 * (`isUnsafeToActivate`, the never-press list every engine shares). Pure.
 */
export function safeStatusFields(fields: readonly StatusField[]): StatusField[] {
  return keepSafeToProbe(fields, (f) => [f.name, ...(f.tested ?? [])]).filter(
    (f) => !f.option || !isUnsafeToActivate(f.option.text ?? f.option.label),
  );
}

/**
 * Runs in the page: the selectors in `shown` whose element is inside one of the elements with an
 * id in `controls`, or holds one (a wrapper around it that was shown).
 */
export function insideControlled(o: { controls: string[]; shown: string[] }): string[] {
  const targets = o.controls
    .map((id) => document.getElementById(id))
    .filter((t): t is HTMLElement => !!t);
  if (!targets.length) return [];
  return o.shown.filter((sel) => {
    let el: Element | null = null;
    try {
      el = document.querySelector(sel);
    } catch {
      return false;
    }
    return !!el && targets.some((t) => t.contains(el) || el.contains(t));
  });
}

/**
 * Pure: the observation without what the field revealed as a disclosure. Content shown inside the
 * elements the field names in `aria-controls` (`disclosed`, from `insideControlled`) is a section
 * it opens, not a status message. Text that changed there (a result count rewritten in a results
 * region the field controls) still counts, and so does everything shown elsewhere.
 */
export function withoutDisclosed(
  obs: StatusObservation,
  disclosed: readonly string[],
): StatusObservation {
  if (!disclosed.length) return obs;
  const drop = new Set(disclosed);
  return {
    ...obs,
    report: { ...obs.report, shown: obs.report.shown.filter((c) => !drop.has(c.selector)) },
  };
}

/**
 * Pure: a field with `aria-expanded` says it shows and hides a section, like a disclosure button,
 * so nothing it shows counts as a status message (`revealsSection`).
 */
export function fieldRevealsSection(f: Pick<StatusField, 'expands'>): boolean {
  return f.expands === true;
}

/** Performs the field's update with real input: typing, choosing an option, or a click. */
async function perform(page: Page, f: StatusField): Promise<void> {
  const field = page.locator(f.selector).first();
  if (f.kind === 'type') {
    await page.keyboard.type(f.number ? TYPED_NUMBER : TYPED_TEXT, { delay: 30 });
  } else if (f.kind === 'select' && f.option) {
    await field.selectOption({ index: f.option.index }, { timeout: 1_000 }).catch(() => undefined);
  } else {
    try {
      await field.click({ timeout: 1_000, noWaitAfter: true });
    } catch {
      await field.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
    }
  }
}

/** Sentence start for the finding message. */
export function fieldPhrase(f: StatusField, selectorFallback = f.selector): string {
  const name = f.name ? quote(f.name) : selectorFallback;
  if (f.kind === 'select') return `Choosing ${quote(f.option?.label ?? '')} in ${name}`;
  if (f.kind === 'check') return `${f.radio ? 'Choosing' : 'Ticking'} ${name}`;
  return `Typing ${quote(f.number ? TYPED_NUMBER : TYPED_TEXT)} into ${name}`;
}

/**
 * Field probe (default state, SC 4.1.3): type a short value into search, filter, counted and
 * number fields, choose another option in selects, and tick checkboxes and radios, each from a
 * fresh load, and report status messages (result counts, characters left, "Sorted by price")
 * that appear without being announced. Only controls that are safe to change are tried, and only
 * text that reads like a status message counts. Stops when the probe budget runs out.
 */
export async function probeStatusFields(d: StatusFieldDriver): Promise<Finding[]> {
  const max = d.settings.probeFields;
  if (max === 0) return [];
  const args = {
    max,
    unsafe: UNSAFE_CONTROL_NAME.source,
    unsafeOption: NEVER_PRESS_PATTERN.source,
  };
  // Most pages have no such field: look on the page as the earlier probes left it and reload
  // only when there is work (or when it can't be read).
  const any = await d.page.evaluate(listStatusFields, args).catch(() => null);
  if (any && !any.length) return [];
  await d.fresh();
  // Read again in Node: the in-page pattern misses zero-width and full-width names.
  // #232: never type into, change or tick anything in a CAPTCHA or a form that holds one.
  const fields = await keepAwayFromCaptcha(
    d.page,
    safeStatusFields(
      await d.page.evaluate(listStatusFields, args).catch(() => [] as StatusField[]),
    ),
    (f) => f.selector,
  );
  const findings: Finding[] = [];
  const reported = new Set<string>();
  let dirty = false;
  for (const f of fields) {
    if (d.outOfTime()) break;
    // A typed value or a change stays on the page: start each field from a fresh load.
    if (dirty || d.navigatedSinceFresh()) await d.fresh();
    dirty = true;
    const acted = await d.act(f.selector, f.kind === 'type' ? 'input' : 'change', true, true, () =>
      perform(d.page, f),
    );
    if (!acted) continue;
    // Content the field reveals in the element it controls is a disclosure, not a message.
    const disclosed =
      f.controls?.length && acted.report.shown.length
        ? await d.page
            .evaluate(insideControlled, {
              controls: f.controls,
              shown: acted.report.shown.map((c) => c.selector).filter(Boolean),
            })
            .catch(() => [] as string[])
        : [];
    const obs = withoutDisclosed(acted, disclosed);
    const judged = judgeStatusMessages(
      d.ctx,
      obs,
      {
        selector: f.selector,
        kind: f.kind === 'type' ? 'input' : 'change',
        phrase: fieldPhrase(f),
        ...(f.name ? { name: f.name } : {}),
      },
      { revealsSection: fieldRevealsSection(f) },
    );
    for (const finding of judged) {
      const key = `${finding.ruleId}|${finding.target.selector}`;
      if (reported.has(key)) continue;
      reported.add(key);
      findings.push(finding);
    }
  }
  return findings;
}
