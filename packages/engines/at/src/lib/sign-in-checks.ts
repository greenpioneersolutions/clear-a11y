/**
 * Sign-in steps that password managers and paste can't get through (WCAG 3.3.8, #232 item 4),
 * read from the page without touching it:
 * - at/partial-password: "characters 2, 5 and 8 of your password" in one-character boxes;
 * - at/password-field-nonstandard: a password field that isn't type="password", or is read-only
 *   behind an on-screen keypad;
 * - at/username-autocomplete-off: autocomplete="off" on the username of a sign-in form (H100).
 * The checks that dispatch events (a pasted code into split boxes, a copy of a shown code) are in
 * `sign-in-probes.ts`, on a fresh load. Nothing here clicks, types, pastes or submits, so these
 * checks also run on recorded flow steps.
 */
import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { isAuthForm } from '../rules/captcha-sign-in.js';
import { classifyCharGroup, partialPasswordRule } from '../rules/partial-password.js';
import {
  detectPasswordFieldNonstandard,
  identWords,
  passwordFieldNonstandardRule,
} from '../rules/password-field-nonstandard.js';
import {
  detectUsernameAutocompleteOff,
  usernameAutocompleteOffRule,
} from '../rules/username-autocomplete-off.js';
import { atFinding, quote } from './findings.js';

/** Most fields read per page. */
const MAX_FIELDS = 100;
/** Most one-character groups read per page. */
const MAX_GROUPS = 20;

/** A group of one-character fields, as read in the page. */
export interface RawCharGroup {
  /** The group's element (fieldset, role=group, form or the boxes' shared parent). */
  selector: string;
  /** Selectors of the boxes, in document order. */
  boxes: string[];
  passwordTypes: number;
  numericTypes: number;
  oneTimeCode: boolean;
  text: string;
  /** Index into `forms`, or -1. */
  form: number;
  html: string;
}

/** One text or password field, as read in the page. */
export interface RawSignInField {
  selector: string;
  type: string;
  autocomplete: string | null;
  label: string;
  ident: string;
  readOnly: boolean;
  inputModeNone: boolean;
  singleChar: boolean;
  /** Index into `forms`, or -1. */
  form: number;
  /** The field comes before its form's first type="password" field. */
  beforePassword: boolean;
  /** Its form, or the region around it, has a button named by each digit 0 to 9. */
  keypad: boolean;
  html: string;
}

export interface RawSignInForm {
  selector: string;
  /** A type="password" field whose autocomplete isn't new-password. */
  currentPassword: boolean;
  /** Any type="password" field. */
  passwordField: boolean;
  otp: boolean;
  names: string;
  autocomplete: string | null;
  /** A show/hide/reveal button or checkbox. */
  revealToggle: boolean;
}

export interface RawSignInPage {
  groups: RawCharGroup[];
  fields: RawSignInField[];
  forms: RawSignInForm[];
}

/**
 * Runs in the page (self-contained): one-character groups, text and password fields, and forms.
 * Reads only; never focuses, types or submits.
 */
export function readSignInPage(args: { maxFields: number; maxGroups: number }): RawSignInPage {
  const h = window.__clearA11y!;
  const clean = (s: string | null | undefined, max = 300) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const textOf = (el: Element | null | undefined, max = 300) =>
    el ? clean((el as HTMLElement).innerText ?? el.textContent, max) : '';
  const byIds = (ids: string | null) =>
    (ids ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => textOf(document.getElementById(id), 200))
      .join(' ');
  const live = (el: Element) => !el.closest('[aria-hidden=true], [inert]') && h.isVisible(el);
  const labelOf = (el: HTMLInputElement) =>
    clean(
      [
        Array.from(el.labels ?? [])
          .map((l) => textOf(l, 200))
          .join(' '),
        byIds(el.getAttribute('aria-labelledby')),
        el.getAttribute('aria-label'),
        el.getAttribute('placeholder'),
      ].join(' '),
    );
  const nameOf = (el: Element) =>
    clean(
      el.getAttribute('aria-label') ||
        byIds(el.getAttribute('aria-labelledby')) ||
        (el instanceof HTMLInputElement ? el.value : textOf(el, 80)),
      80,
    );
  const TEXT = ['', 'text', 'password', 'tel', 'number'];
  const NUMERIC = (el: HTMLInputElement) =>
    el.type === 'tel' ||
    el.type === 'number' ||
    (el.getAttribute('inputmode') ?? '').toLowerCase() === 'numeric';

  const forms = Array.from(document.forms);
  const formOf = (el: Element) => {
    const f = (el as HTMLInputElement).form ?? el.closest('form');
    return f ? forms.indexOf(f) : -1;
  };

  const inputs = Array.from(document.querySelectorAll('input'))
    .filter((el) => TEXT.includes((el.getAttribute('type') ?? '').toLowerCase()) && live(el))
    .slice(0, args.maxFields * 2);

  // One-character groups: boxes with maxlength 1 that share a fieldset, group, form or parent.
  const byContainer = new Map<Element, HTMLInputElement[]>();
  for (const el of inputs) {
    if (el.maxLength !== 1) continue;
    const container =
      el.closest('fieldset, [role=group], form') ??
      el.parentElement?.parentElement ??
      el.parentElement ??
      document.body;
    const list = byContainer.get(container) ?? [];
    list.push(el);
    byContainer.set(container, list);
  }
  const groups: RawCharGroup[] = [];
  for (const [container, boxes] of byContainer) {
    if (groups.length >= args.maxGroups || boxes.length < 2) continue;
    const form = formOf(container) >= 0 ? formOf(container) : formOf(boxes[0]!);
    const formEl = forms[form];
    let heading = '';
    if (formEl) {
      let before = formEl.previousElementSibling;
      while (before && !/^(H[1-6]|P)$/.test(before.tagName)) before = before.previousElementSibling;
      heading = textOf(before, 200);
    }
    groups.push({
      selector: h.selector(container),
      boxes: boxes.slice(0, 12).map((b) => h.selector(b)),
      passwordTypes: boxes.filter((b) => b.type === 'password').length,
      numericTypes: boxes.filter(NUMERIC).length,
      oneTimeCode: boxes.some((b) =>
        (b.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes('one-time-code'),
      ),
      text: clean(
        [
          container.getAttribute('aria-label'),
          byIds(container.getAttribute('aria-labelledby')),
          textOf(container, 500),
          ...boxes.slice(0, 12).map(labelOf),
          heading,
        ].join(' '),
        1000,
      ),
      form,
      html: h.snippet(container),
    });
  }

  // Keypads: forms (or regions) with a button for each digit.
  const keypadCache = new Map<Element, boolean>();
  const hasKeypad = (el: Element): boolean => {
    const region =
      (el as HTMLInputElement).form ?? el.closest('form, fieldset, [role=group], section, main');
    if (!region) return false;
    const cached = keypadCache.get(region);
    if (cached !== undefined) return cached;
    const digits = new Set<string>();
    for (const b of Array.from(
      region.querySelectorAll('button, [role=button], input[type=button]'),
    ).slice(0, 100)) {
      const n = nameOf(b);
      if (n.length === 1 && n >= '0' && n <= '9') digits.add(n);
    }
    const found = digits.size === 10;
    keypadCache.set(region, found);
    return found;
  };

  const fields = inputs.slice(0, args.maxFields).map((el): RawSignInField => {
    const form = formOf(el);
    const firstPassword = forms[form]?.querySelector('input[type=password]');
    return {
      selector: h.selector(el),
      type: (el.getAttribute('type') ?? '').toLowerCase(),
      autocomplete: el.getAttribute('autocomplete')?.toLowerCase() ?? null,
      label: labelOf(el),
      ident: clean(`${el.getAttribute('name') ?? ''} ${el.id}`, 200),
      readOnly: el.readOnly,
      inputModeNone: (el.getAttribute('inputmode') ?? '').toLowerCase() === 'none',
      singleChar: el.maxLength === 1,
      form,
      beforePassword:
        !!firstPassword &&
        firstPassword !== el &&
        !!(el.compareDocumentPosition(firstPassword) & Node.DOCUMENT_POSITION_FOLLOWING),
      keypad: hasKeypad(el),
      html: h.snippet(el),
    };
  });

  const rawForms = forms.map((form): RawSignInForm => {
    const passwords = Array.from(form.querySelectorAll('input[type=password]'));
    const heading = form.querySelector('h1, h2, h3, h4, h5, h6, legend');
    let before = form.previousElementSibling;
    while (before && !/^H[1-6]$/.test(before.tagName)) before = before.previousElementSibling;
    const submit = form.querySelector(
      'button[type=submit], button:not([type]), input[type=submit]',
    );
    const toggles = Array.from(
      form.querySelectorAll('button, [role=button], [role=switch], input[type=checkbox]'),
    ).slice(0, 30);
    return {
      selector: h.selector(form),
      currentPassword: passwords.some(
        (p) => !(p.getAttribute('autocomplete') ?? '').toLowerCase().includes('new-password'),
      ),
      passwordField: passwords.length > 0,
      otp: form.querySelector('[autocomplete~="one-time-code" i]') !== null,
      names: clean(
        [
          form.getAttribute('aria-label'),
          byIds(form.getAttribute('aria-labelledby')),
          form.id.replace(/[-_]/g, ' '),
          form.getAttribute('name'),
          (form.getAttribute('action') ?? '').replace(/[-_/.]/g, ' '),
          textOf(heading, 120),
          textOf(before, 120),
          submit ? nameOf(submit) : '',
        ].join(' '),
        600,
      ),
      autocomplete: form.getAttribute('autocomplete')?.toLowerCase() ?? null,
      revealToggle: toggles.some((t) => {
        const label =
          t instanceof HTMLInputElement ? Array.from(t.labels ?? []).map((l) => textOf(l, 80)) : [];
        return /\b(show|hide|reveal)\b/i.test(clean([nameOf(t), ...label].join(' '), 120));
      }),
    };
  });

  return { groups, fields, forms: rawForms };
}

/**
 * Pure: the findings for what the page read. Exported for unit tests.
 */
export function analyzeSignIn(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  raw: RawSignInPage,
): Finding[] {
  const findings: Finding[] = [];
  const signIn = raw.forms.map((f) => isAuthForm(f));
  const inSignIn = (form: number) => form >= 0 && signIn[form] === true;

  // at/partial-password
  for (const g of raw.groups) {
    if (classifyCharGroup({ ...g, count: g.boxes.length }) !== 'partial-password') continue;
    findings.push(
      atFinding(ctx, partialPasswordRule, {
        selector: g.selector,
        confidence: 0.7,
        message: `This sign-in step asks for single characters of a password or memorable word in ${g.boxes.length} separate boxes (${quote(g.text, 100)}). Password managers and paste can't fill them, so people must remember the whole secret and count through it to find each character.`,
        evidence: {
          html: g.html,
          data: { boxes: g.boxes, masked: g.passwordTypes, signIn: inSignIn(g.form) },
        },
      }),
    );
  }

  for (const f of raw.fields) {
    const form = f.form >= 0 ? raw.forms[f.form] : undefined;
    const words = identWords(f.ident);
    const what = f.label ? quote(f.label) : f.selector;

    // at/password-field-nonstandard
    const problems = detectPasswordFieldNonstandard({
      type: f.type,
      autocomplete: f.autocomplete ?? '',
      label: f.label,
      identWords: words,
      readOnly: f.readOnly,
      inputModeNone: f.inputModeNone,
      keypad: f.keypad,
      signIn: inSignIn(f.form),
      revealToggle: form?.revealToggle ?? false,
      singleChar: f.singleChar,
    });
    if (problems.length) {
      const parts = [
        problems.includes('not-masked-type')
          ? `is a ${f.type ? `type="${f.type}"` : 'text'} field, not type="password"`
          : '',
        problems.includes('read-only')
          ? `is ${f.readOnly ? 'read-only' : 'kept from the keyboard (inputmode="none")'}${f.keypad ? ' and filled from an on-screen keypad' : ''}`
          : '',
      ].filter(Boolean);
      findings.push(
        atFinding(ctx, passwordFieldNonstandardRule, {
          selector: f.selector,
          ...(f.label ? { name: f.label } : {}),
          confidence: 0.5,
          message: `The password field ${what} ${parts.join(', and ')}. Password managers look for a normal, editable password field, so they may not fill this one, and people may have to remember and enter the secret themselves.`,
          question: `This field asks for a password or passcode but ${parts.join(' and ')}. Can a password manager fill it, or can people paste into it, without using the keypad or typing from memory?`,
          evidence: {
            html: f.html,
            data: { problems, type: f.type, readOnly: f.readOnly, keypad: f.keypad },
          },
        }),
      );
    }

    // at/username-autocomplete-off
    if (
      detectUsernameAutocompleteOff({
        type: f.type,
        autocomplete: f.autocomplete,
        formAutocomplete: form?.autocomplete ?? null,
        label: f.label,
        identWords: words,
        signIn: inSignIn(f.form) && (form?.passwordField ?? false),
        beforePassword: f.beforePassword,
      })
    ) {
      const onForm = !f.autocomplete || f.autocomplete.trim() === '';
      findings.push(
        atFinding(ctx, usernameAutocompleteOffRule, {
          selector: f.selector,
          ...(f.label ? { name: f.label } : {}),
          confidence: 0.5,
          message: `The username field ${what} of this sign-in form turns autofill off (autocomplete="off"${onForm ? ' on the form' : ''}). Password managers use it to find the saved sign-in, so people may have to remember and type their username and password.`,
          question: `The sign-in form's username field has autocomplete="off". Do password managers and the browser still offer to fill this sign-in (username and password)?`,
          fix: 'Use autocomplete="username" on this field (and autocomplete="current-password" on the password field).',
          evidence: { html: f.html, data: { autocomplete: f.autocomplete, onForm } },
        }),
      );
    }
  }
  return findings;
}

/** Reads the page and returns the partial-password, password-field and username findings. */
export async function runSignInChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page
    .evaluate(readSignInPage, { maxFields: MAX_FIELDS, maxGroups: MAX_GROUPS })
    .catch((err: unknown) => {
      ctx.log.debug('engine-at: sign-in read failed', { error: String(err) });
      return null;
    });
  return raw ? analyzeSignIn(ctx, raw) : [];
}
