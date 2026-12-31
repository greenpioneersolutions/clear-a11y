import type { Engine } from '@clear-a11y/browser';
import {
  createFinding,
  isCommitLikeName,
  nameWords as wordsOf,
  type Finding,
  type FlowControlSeen,
  type FlowStep,
  type RuleMeta,
} from '@clear-a11y/core';
import { ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';
import { pageKey, quote, RUNNER_ENGINE, shortPath } from './page-titles.js';

/**
 * Checks that follow a form from one page of a journey to the next (#119): 3.3.7 Redundant Entry
 * and 3.3.4 Error Prevention (Legal, Financial, Data). One page can't show either: whether a field
 * asks for something an earlier step collected, and whether a payment can be reviewed or reversed,
 * depend on the step before or after. The runner reads each page's forms once (default state, first
 * viewport; `readFormJourney` in form-journey-page.ts), and, after the last page, joins the pages:
 *
 * - **In a scan of pages** the journey is the forms themselves: an earlier page's form submits to
 *   (its `action`), or links from inside it to, a later scanned page. Pages no form leads to are
 *   never joined, so a list of unrelated pages, a search form repeated on every page or a site
 *   whose result pages were never scanned adds nothing.
 * - **In a recorded flow** the journey is the flow's own order of `scan` steps (`flowFormJourneyFindings`).
 *
 * - **3.3.7** (`states/redundant-entry`, `needs-review`): a later page's form asks, with an empty
 *   field, for what an earlier page's form already asked (the same autocomplete field, ignoring
 *   `shipping`/`billing` and sections, or the same label), and the later page offers no way to reuse
 *   it: no prefill, no "same as" choice, no saved value to pick and no suggestion list. Passwords,
 *   one-time codes and card details are left out (the security exception), and so are hidden,
 *   disabled and search fields. Re-entering can be essential, or the earlier answer may no longer be
 *   valid: a person decides.
 * - **3.3.4** (`states/error-prevention-missing`, `needs-review`): a form whose submit control has a
 *   commit-like name (`isCommitLikeName`: "Pay", "Place order", "Submit") and a financial or legal
 *   signal (an amount in the control's name, a card, payment or amount field, an agreement or
 *   contract field) submits to a scanned next page, and neither page offers a way to review,
 *   correct, confirm or reverse it: the page isn't a review step (a "Review", "Confirm" or "Check
 *   your answers" heading, or a change or edit control), the form has no confirmation checkbox, and
 *   the next page is no review step and shows no cancel, undo, change or amend control. The same
 *   rule covers 3.3.4's third case, data: a submit control whose name, as whole words, deletes
 *   stored data ("Delete my account", "Remove saved card", "Clear history", "Close account"), when
 *   neither page asks people to confirm (a confirmation heading, checkbox, typed word or password,
 *   or a confirm prompt in the markup) and the next page is no confirmation step and offers no
 *   undo, restore or cancel control and no grace period ("restore within 30 days"). Never a
 *   `violation`: whether a submission is reversible, or checked for errors, can't be proven from
 *   the page, and a confirmation dialog opened by a script is only seen by pressing (Understanding
 *   3.3.4).
 *
 * The checks only read: they never type, submit or press anything. The rule ids are under
 * `states/`, next to engine-states' form rules; the findings name the runner as their engine. They
 * run when engine-states runs.
 */

const UNDERSTANDING_337 = 'https://www.w3.org/WAI/WCAG22/Understanding/redundant-entry.html';
const UNDERSTANDING_334 =
  'https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html';

export const redundantEntryRule: RuleMeta = {
  id: 'states/redundant-entry',
  engine: RUNNER_ENGINE,
  wcag: ['3.3.7'],
  tier: 'needs-review',
  title: 'A step asks again for information an earlier step collected',
  description:
    'A form on a later step of a journey asks, with empty fields, for information a form on an earlier step already asked for (an address entered for delivery, asked again for billing), and offers no way to reuse it: nothing is filled in, and there is no "same as" option or earlier answer to pick. People with memory or cognitive disabilities have to recall it, and people who type slowly or with difficulty have to enter it again.',
  fix: 'Fill the fields in from the earlier step, or offer the earlier answer to pick: a "Billing address is the same as the delivery address" checkbox, a list of saved addresses, or the earlier answer shown next to the field. Asking again is fine when it is essential (a memory test), needed for security (a password), or the earlier answer is no longer valid.',
};

export const errorPreventionMissingRule: RuleMeta = {
  id: 'states/error-prevention-missing',
  engine: RUNNER_ENGINE,
  wcag: ['3.3.4'],
  tier: 'needs-review',
  title: 'A payment, legal commitment or data deletion has no review, confirmation or undo',
  description:
    'A form submits a payment, a purchase or a legal agreement in one press ("Pay £184.00 now"), or deletes data people stored ("Delete my account"), and neither its page nor the page after it offers a way to review and correct the details first, a confirmation step, or a way to cancel, undo or restore the submission afterwards. People who mistype, misread or press the wrong control (often people with reading, motor or cognitive disabilities) can be charged, bound or lose their data by a mistake they could not catch.',
  fix: 'Do at least one of these: add a review step that shows the details with links to change them and a final "Place order" button; add a checkbox such as "I have checked these details" beside the submit button; or let people cancel or change the submission for a stated time afterwards, with a "Cancel this order" control on the confirmation page. For a deletion, ask people to confirm on a separate step ("Are you sure? Type DELETE to confirm"), or keep the data for a stated time with an "Undo" or "Restore" control on the next page.',
};

/** What `errorPreventionFinding` evidence names as the kind of submission. */
export type ErrorPreventionKind = 'commitment' | 'deletion';

/** Rules this module reports (registered through `allRules()`). */
export const formJourneyRules: readonly RuleMeta[] = [
  errorPreventionMissingRule,
  redundantEntryRule,
];

/** Pages joined per scan; later pages are left out (the join is quadratic). */
export const MAX_PAGES = 200;
/** Forms read per page, fields and controls per form, and controls per page (the page reader's caps). */
export const FORM_LIMITS = {
  maxForms: 20,
  maxFields: 100,
  maxControls: 50,
  maxPageControls: 300,
  maxOptions: 20,
};
/** Characters of a label, name or text kept. */
const TEXT_CHARS = 200;
/** Characters of a form's text read for an amount, and of a page's text read for a grace period. */
const FORM_TEXT_CHARS = 2000;
/** Fields named in a message; the rest are counted. */
const LISTED = 4;
/** Items kept in evidence. */
const EVIDENCE_ITEMS = 50;

/** A field of a form as the page reader sees it. Only whether it holds a value is read, never the value. */
export interface FormField {
  selector: string;
  /** `input`, `select` or `textarea`. */
  tag: string;
  /** The input's `type`, lower case (`text` for select and textarea). */
  type: string;
  /** The `name` attribute. */
  name: string;
  /** The `autocomplete` attribute as written. */
  autocomplete: string;
  /** Its label: `aria-labelledby`, `aria-label`, `<label>`, `title`, else `placeholder`. */
  label: string;
  /** Laid out and not `visibility: hidden`. */
  rendered: boolean;
  /** Not disabled and not read-only. */
  editable: boolean;
  /** Holds a value already (prefilled, or a non-empty option chosen). */
  filled: boolean;
  /** Has a suggestion list (`list` pointing at a `<datalist>`). */
  list: boolean;
}

/** A link, button, checkbox, radio button or select of a form or page, by its name. */
export interface FormControl {
  selector: string;
  /** `link`, `button`, `submit`, `checkbox`, `radio` or `select`. */
  kind: 'link' | 'button' | 'submit' | 'checkbox' | 'radio' | 'select';
  /** Accessible name (or label, for checkboxes, radio buttons and selects). */
  name: string;
  /** For links: the resolved address. */
  href?: string;
  /** For selects: the options' text, the first few. */
  options?: string[];
  /**
   * For submit controls: the markup asks to confirm on press (`data-confirm`, `data-turbo-confirm`,
   * `hx-confirm`, or `confirm(` in an `onclick` attribute).
   */
  confirms?: boolean;
}

/** One form (or, with selector `body`, the fields outside any form) as the page reader sees it. */
export interface PageForm {
  selector: string;
  /** Where it submits (resolved, no fragment); "" for none, the page itself or a script. */
  action: string;
  /** A search form: `role="search"`, inside a search landmark, or with a search field. */
  search: boolean;
  fields: FormField[];
  /** Submit buttons, links, buttons, checkboxes, radio buttons and selects inside it. */
  controls: FormControl[];
  /** The form's text, for an amount near the submit control. */
  text: string;
  /** The markup asks to confirm on submit (`data-confirm` and the like, or `confirm(` in `onsubmit`). */
  confirms?: boolean;
}

/** What the runner read from one page (or flow step) for the journey checks. */
export interface PageFormView {
  url: string;
  viewport: string;
  /** `default` for a page, the flow state (`checkout/payment`) for a flow step. */
  state: string;
  title: string;
  /** The first `<h1>` in `<main>`, else the first `<h1>`. */
  heading: string;
  forms: PageForm[];
  /** Links and buttons anywhere on the page (cancel, undo, change, "use this address"). */
  controls: FormControl[];
  /**
   * The text of `<main>` (else the body), cut to 2,000 characters, for a grace period on the page
   * after a deletion ("You can restore your account within 30 days"). Only compared, never reported.
   */
  text?: string;
}

/** True when the scan runs engine-states: the journey checks run with it. */
export function formJourneyCheckEnabled(engines: readonly Pick<Engine, 'name'>[]): boolean {
  return engines.some((e) => e.name === STATES_ENGINE);
}

/** Lower-case words of a text (core's `nameWords`: letters and digits, read by hand). Pure. */
const words = (text: string): string[] => wordsOf(text.slice(0, TEXT_CHARS));

/** True when `ws` holds one of `phrases` (each one or more words) as whole words in a row. Pure. */
export function hasPhrase(ws: readonly string[], phrases: readonly string[]): boolean {
  return phrases.some((phrase) => {
    const p = phrase.split(' ');
    for (let i = 0; i + p.length <= ws.length; i++) {
      if (p.every((w, j) => ws[i + j] === w)) return true;
    }
    return false;
  });
}

/**
 * Words of a `name` attribute, split at case changes and non-letters ("cardNumber" and
 * "card_number" read "card number"), read by hand. Pure.
 */
export function nameAttrWords(name: string): string[] {
  let spaced = '';
  const text = name.slice(0, TEXT_CHARS);
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    const prev = i > 0 ? text.charAt(i - 1) : '';
    if (prev && /[a-z]/.test(prev) && /[A-Z]/.test(ch)) spaced += ' ';
    spaced += ch;
  }
  return words(spaced);
}

// ---------------------------------------------------------------------------------------------
// 3.3.7: what a field asks for
// ---------------------------------------------------------------------------------------------

/** Autocomplete tokens that only say whose or which copy of a field it is. */
const AUTOCOMPLETE_QUALIFIERS = new Set([
  'shipping',
  'billing',
  'home',
  'work',
  'mobile',
  'fax',
  'pager',
  'webauthn',
]);
/** Input types that never ask for information a person types again. */
const SKIPPED_TYPES = new Set([
  'hidden',
  'password',
  'checkbox',
  'radio',
  'submit',
  'button',
  'reset',
  'image',
  'file',
  'search',
  'range',
  'color',
]);
/** Autocomplete fields asked again for security (3.3.7's exception): passwords, codes, cards. */
const SECURITY_AUTOCOMPLETE = new Set(['current-password', 'new-password', 'one-time-code']);
/** Label words that name something asked again for security, or a search. */
const SECURITY_LABEL = [
  'password',
  'passcode',
  'passphrase',
  'pin',
  'cvv',
  'cvc',
  'csc',
  'captcha',
  'security code',
  'verification code',
  'one time',
  'otp',
  'card number',
  'search',
];

/**
 * The autocomplete field a field asks for ("address-line1" for `billing address-line1`,
 * "email" for `section-a email`), lower case, or "" when the attribute names none (`on`, `off`,
 * empty). A value longer than 200 characters is read up to the cap, without the token the cap
 * cuts. Pure.
 */
export function autocompleteField(autocomplete: string): string {
  const tokens = autocomplete.slice(0, TEXT_CHARS).toLowerCase().trim().split(/\s+/);
  // Past the length cap the last token may be cut short ("se" of "section-"): it never counts.
  if (autocomplete.length > TEXT_CHARS) tokens.pop();
  const kept = tokens.filter(
    (t) => t && !t.startsWith('section-') && !AUTOCOMPLETE_QUALIFIERS.has(t),
  );
  const field = kept[kept.length - 1] ?? '';
  return field === 'on' || field === 'off' ? '' : field;
}

/** What a field asks for, to compare it with a field on another step. */
export interface FieldAsk {
  /** The autocomplete field, "" when none. */
  autocomplete: string;
  /** The label's words joined, "" when it has none. */
  label: string;
}

/**
 * What a field asks for, or undefined when it is not a question a person could be asked twice:
 * checkboxes, radio buttons, buttons, hidden, search and password fields, and fields asked again
 * for security (passwords, one-time codes, card details: 3.3.7's exception). Pure.
 */
export function fieldAsk(
  field: Pick<FormField, 'type' | 'autocomplete' | 'label' | 'name'>,
): FieldAsk | undefined {
  if (SKIPPED_TYPES.has(field.type)) return undefined;
  const autocomplete = autocompleteField(field.autocomplete);
  if (SECURITY_AUTOCOMPLETE.has(autocomplete) || autocomplete.startsWith('cc-')) return undefined;
  const label = words(field.label);
  if (hasPhrase(label, SECURITY_LABEL) || hasPhrase(nameAttrWords(field.name), ['search', 'q']))
    return undefined;
  if (!autocomplete && label.length === 0) return undefined;
  return { autocomplete, label: label.join(' ') };
}

/**
 * True when two fields ask for the same thing: the same autocomplete field when both name one
 * (`shipping postal-code` and `billing postal-code`), else the same label words ("Address line
 * 1"). Pure.
 */
export function sameAsk(a: FieldAsk, b: FieldAsk): boolean {
  if (a.autocomplete && b.autocomplete) return a.autocomplete === b.autocomplete;
  return a.label !== '' && a.label === b.label;
}

/** A field a later form asks with nothing to reuse: shown, editable, empty and with no suggestions. Pure. */
export function asksAgain(
  field: Pick<FormField, 'rendered' | 'editable' | 'filled' | 'list'>,
): boolean {
  return field.rendered && field.editable && !field.filled && !field.list;
}

/** Names of choices that reuse an earlier answer ("Same as delivery address", "Use a saved address"). */
const REUSE_PHRASES = [
  'same as',
  'same address',
  'same details',
  'as above',
  'use this address',
  'use my',
  'use the same',
  'use saved',
  'use a saved',
  'use delivery address',
  'use shipping address',
  'use billing address',
  'use the delivery address',
  'use the shipping address',
  'use the billing address',
  'saved address',
  'saved addresses',
  'saved details',
  'previous address',
  'address book',
  'copy from',
  'copy my',
];

/**
 * A control on the later page that offers the earlier answer, or undefined: a checkbox, radio
 * button, select or button named like "Same as delivery address" or "Use a saved address". Pure.
 */
export function reuseOptionOf(
  view: Pick<PageFormView, 'forms' | 'controls'>,
): FormControl | undefined {
  const controls = [...view.forms.flatMap((f) => f.controls), ...view.controls];
  return controls.find((c) => {
    if (c.kind === 'link') return false;
    if (hasPhrase(words(c.name), REUSE_PHRASES)) return true;
    return c.kind === 'select' && (c.options ?? []).some((o) => hasPhrase(words(o), REUSE_PHRASES));
  });
}

/** A form that is the same form on both pages (a header form): the same action and field names. */
const formSignature = (form: PageForm): string =>
  `${form.action ? pageKey(form.action) : ''}|${form.fields
    .map((f) => f.name)
    .sort()
    .join(',')}`;

/** True when a form leads to `url`: it submits there, or a link inside it goes there. Pure. */
export function formLeadsTo(form: PageForm, url: string): boolean {
  const target = pageKey(url);
  if (form.action && pageKey(form.action) === target) return true;
  return form.controls.some((c) => c.kind === 'link' && c.href && pageKey(c.href) === target);
}

/** One field asked again, with the earlier field it repeats. */
export interface RepeatedField {
  label: string;
  autocomplete?: string;
  earlier: string;
  later: string;
}

/**
 * The fields of the `later` page's forms that ask, with nothing to reuse, for what a form of the
 * `earlier` page asked (search forms and a form repeated on both pages left out). `leads`, when
 * given, keeps only earlier forms that pass it (in a scan: forms that lead to the later page). Pure.
 */
export function repeatedFields(
  earlier: PageFormView,
  later: PageFormView,
  leads?: (form: PageForm) => boolean,
): { form: PageForm; fields: RepeatedField[] } | undefined {
  const asked: { field: FormField; ask: FieldAsk; form: PageForm }[] = [];
  for (const form of earlier.forms) {
    if (form.search || (leads && !leads(form))) continue;
    for (const field of form.fields) {
      if (!field.rendered) continue;
      const ask = fieldAsk(field);
      if (ask) asked.push({ field, ask, form });
    }
  }
  if (!asked.length) return undefined;
  for (const form of later.forms) {
    if (form.search) continue;
    const fields: RepeatedField[] = [];
    for (const field of form.fields) {
      if (!asksAgain(field)) continue;
      const ask = fieldAsk(field);
      if (!ask) continue;
      const hit = asked.find(
        (a) => sameAsk(a.ask, ask) && formSignature(a.form) !== formSignature(form),
      );
      if (!hit) continue;
      fields.push({
        label: field.label || hit.field.label,
        ...(ask.autocomplete ? { autocomplete: ask.autocomplete } : {}),
        earlier: hit.field.selector,
        later: field.selector,
      });
    }
    if (fields.length) return { form, fields };
  }
  return undefined;
}

/** What the 3.3.7 question says was looked for on the later page. */
export const REUSE_LOOKED_FOR = [
  'the field filled in already',
  'a "same as" choice or a button that fills the fields in',
  'a saved or earlier answer to pick (a select, radio buttons or a suggestion list)',
];

const listed = (labels: readonly string[]): string => {
  const shown = labels.slice(0, LISTED).map((l) => quote(l, 60));
  const more = labels.length - LISTED;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  if (shown.length <= 1) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
};

/** Where a step is, for messages: its address, and in a flow its state. */
const stepName = (view: Pick<PageFormView, 'url' | 'state'>): string =>
  view.state === 'default' ? shortPath(view.url) : `${view.state} (${shortPath(view.url)})`;

/** The 3.3.7 question for a later page that asks again for what `earlier` collected. Pure. */
export function redundantEntryFinding(
  earlier: PageFormView,
  earlierForm: PageForm,
  later: PageFormView,
  laterForm: PageForm,
  fields: readonly RepeatedField[],
): Finding {
  const first = fields[0] as RepeatedField;
  const labels = fields.map((f) => f.label || f.autocomplete || f.later);
  const what = listed(labels);
  const from = stepName(earlier);
  return createFinding({
    ruleId: redundantEntryRule.id,
    wcag: redundantEntryRule.wcag,
    tier: redundantEntryRule.tier,
    confidence: 0.6,
    engine: RUNNER_ENGINE,
    page: { url: later.url, state: later.state, viewport: later.viewport },
    target: { selector: first.later },
    message: `This form asks again for ${what}, which the form on an earlier step of the journey (${from}) already asked for. Nothing here fills ${fields.length > 1 ? 'them' : 'it'} in or offers the earlier answer to pick, so people with memory or cognitive disabilities must recall it, and people who type with difficulty must enter it again (${UNDERSTANDING_337}).`,
    question: `The form at ${from} asked for ${what}, and this step asks for ${fields.length > 1 ? 'them' : 'it'} again, empty, with no "same as" choice and no earlier answer to pick. Asking again is allowed when it is essential, needed for security, or the earlier answer is no longer valid. Does this step make people type again information they already gave, with no way to reuse it?`,
    fix: redundantEntryRule.fix,
    evidence: {
      data: {
        earlierPage: earlier.url,
        ...(earlier.state !== 'default' ? { earlierState: earlier.state } : {}),
        earlierForm: earlierForm.selector,
        laterForm: laterForm.selector,
        fields: fields.slice(0, EVIDENCE_ITEMS),
        lookedFor: REUSE_LOOKED_FOR,
      },
    },
  });
}

// ---------------------------------------------------------------------------------------------
// 3.3.4: a commitment with no review, confirmation or undo
// ---------------------------------------------------------------------------------------------

/** Currency symbols that mark an amount when a digit is next to them. */
const CURRENCY_SYMBOLS = new Set([
  '£',
  '$',
  '€',
  '¥',
  '₹',
  '₩',
  '₽',
  '₺',
  '₪',
  '₫',
  '฿',
  '₦',
  '₱',
  '₴',
  '₣',
]);
/** Currency codes and words that mark an amount when a number word is next to them. */
const CURRENCY_WORDS = new Set([
  'eur',
  'usd',
  'gbp',
  'jpy',
  'chf',
  'cad',
  'aud',
  'nzd',
  'sek',
  'nok',
  'dkk',
  'pln',
  'inr',
  'euro',
  'euros',
  'dollar',
  'dollars',
  'pound',
  'pounds',
]);

const isDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

/**
 * True when a text names an amount of money: a currency symbol with a digit beside it ("£184.00",
 * "20 €"), or a currency code or word beside a number ("184.00 EUR", "USD 20"). Read by hand over
 * at most 2,000 characters: no regex. Pure.
 */
export function hasMoneyAmount(text: string): boolean {
  const t = text.slice(0, FORM_TEXT_CHARS);
  for (let i = 0; i < t.length; i++) {
    if (!CURRENCY_SYMBOLS.has(t.charAt(i))) continue;
    const after = t.charAt(i + 1) === ' ' ? t.charAt(i + 2) : t.charAt(i + 1);
    const before = i > 0 && t.charAt(i - 1) === ' ' ? t.charAt(i - 2) : t.charAt(i - 1);
    if (isDigit(after) || (i > 0 && isDigit(before))) return true;
  }
  const ws = wordsOf(t);
  for (let i = 0; i < ws.length; i++) {
    if (!CURRENCY_WORDS.has(ws[i] as string)) continue;
    const prev = ws[i - 1] ?? '';
    const next = ws[i + 1] ?? '';
    if ((prev && isDigit(prev.charAt(0))) || (next && isDigit(next.charAt(0)))) return true;
  }
  return false;
}

/** Autocomplete fields of a payment. */
const PAYMENT_AUTOCOMPLETE = new Set(['transaction-amount', 'transaction-currency']);
/** Label or name words of a payment field. */
const PAYMENT_WORDS = [
  'card number',
  'card',
  'iban',
  'bic',
  'swift',
  'sort code',
  'account number',
  'routing number',
  'amount',
  'payment',
  'expiry',
  'expiry date',
  'cvv',
  'cvc',
  'security code',
];
/** Label words of a legal commitment. */
const LEGAL_WORDS = [
  'agreement',
  'contract',
  'signature',
  'i agree',
  'i accept',
  'agree to the terms',
  'accept the terms',
  'terms and conditions',
];
/** Checkbox labels that confirm the submission (G155): "I have checked these details". */
const CONFIRM_WORDS = [
  'confirm',
  'i confirm',
  'confirmed',
  'reviewed',
  'i have checked',
  'have checked',
  'are correct',
  'is correct',
  'i understand',
];
/** Headings and titles of a review step (G98): "Review your order", "Check your answers". */
const REVIEW_WORDS = [
  'review',
  'confirm',
  'check your answers',
  'check your details',
  'check your order',
  'check your payment',
  'summary',
];
/** Names of controls that correct details before the submission (G98): "Change", "Edit". */
const CORRECT_WORDS = ['change', 'edit', 'amend'];
/** Names of controls on the result page that reverse or change the submission (G164, G99). */
const REVERSE_WORDS = ['cancel', 'undo', 'change', 'edit', 'amend', 'modify', 'revert', 'withdraw'];

/** Why a form is a financial or legal commitment, or undefined. Pure. */
export function commitmentSignal(form: PageForm, submitName: string): string | undefined {
  if (hasMoneyAmount(submitName)) return `the amount in ${quote(submitName)}`;
  for (const field of form.fields) {
    const ac = autocompleteField(field.autocomplete);
    if (ac.startsWith('cc-') || PAYMENT_AUTOCOMPLETE.has(ac))
      return `the payment field ${quote(field.label || ac)}`;
    const ws = [...words(field.label), ...nameAttrWords(field.name)];
    if (field.type !== 'checkbox' && field.type !== 'radio' && hasPhrase(ws, PAYMENT_WORDS))
      return `the payment field ${quote(field.label || field.name)}`;
    if (hasPhrase(words(field.label), LEGAL_WORDS))
      return `the agreement field ${quote(field.label)}`;
  }
  for (const c of form.controls) {
    if ((c.kind === 'checkbox' || c.kind === 'radio') && hasPhrase(words(c.name), LEGAL_WORDS))
      return `the agreement field ${quote(c.name)}`;
  }
  // A paying name ("Pay now") with an amount in the form's own text ("Total £184.00").
  if (
    hasPhrase(words(submitName), ['pay', 'buy', 'purchase', 'donate', 'transfer']) &&
    hasMoneyAmount(form.text)
  )
    return `${quote(submitName)} and the amount in the form`;
  return undefined;
}

/** The commit-like submit control of a form that is a financial or legal commitment, or undefined. Pure. */
export function commitOf(form: PageForm): { submit: FormControl; signal: string } | undefined {
  if (form.search || form.selector === 'body') return undefined;
  for (const submit of form.controls) {
    if (submit.kind !== 'submit' || !isCommitLikeName(submit.name)) continue;
    if (hasPhrase(words(submit.name), ['search'])) continue;
    const signal = commitmentSignal(form, submit.name);
    if (signal) return { submit, signal };
  }
  return undefined;
}

/** A checkbox in the form that confirms the submission (G155), or undefined. Pure. */
export function confirmBoxOf(form: PageForm): FormControl | undefined {
  return form.controls.find(
    (c) => c.kind === 'checkbox' && hasPhrase(words(c.name), CONFIRM_WORDS),
  );
}

/** Why a page is a review step (a review heading or title, or a change or edit control), or undefined. Pure. */
export function reviewOf(
  view: Pick<PageFormView, 'title' | 'heading' | 'controls' | 'forms'>,
): string | undefined {
  for (const [what, text] of [
    ['main heading', view.heading],
    ['title', view.title],
  ] as const) {
    if (hasPhrase(words(text), REVIEW_WORDS)) return `the ${what} ${quote(text)}`;
  }
  const controls = [...view.controls, ...view.forms.flatMap((f) => f.controls)];
  const edit = controls.find(
    (c) => (c.kind === 'link' || c.kind === 'button') && hasPhrase(words(c.name), CORRECT_WORDS),
  );
  return edit ? `the control ${quote(edit.name)}` : undefined;
}

/** A control on the result page that reverses or changes the submission, or undefined. Pure. */
export function reversalOf(
  view: Pick<PageFormView, 'controls' | 'forms'>,
): FormControl | undefined {
  const controls = [...view.controls, ...view.forms.flatMap((f) => f.controls)];
  return controls.find(
    (c) =>
      (c.kind === 'link' || c.kind === 'button' || c.kind === 'submit') &&
      hasPhrase(words(c.name), REVERSE_WORDS),
  );
}

/** What the 3.3.4 question says was looked for. */
export const SAFEGUARDS_LOOKED_FOR = [
  'a review step on this page (a "Review", "Confirm" or "Check your answers" heading, or a change or edit control)',
  'a confirmation checkbox beside the submit control ("I have checked these details")',
  'on the next page: a review step, or a cancel, undo, change or amend control',
];

// 3.3.4's data case: a deletion with no confirmation or undo ----------------------------------

/**
 * Words of a submit control that delete stored data, matched as whole words. Each is also a
 * commit-like phrase (`isCommitLikeName`), so engines never press such a control on a flow page.
 * "Close" and "cancel" count only with what they close ("Close account", "Cancel subscription"),
 * and "clear" only with a data word in the control's own name (`DATA_WORDS`).
 */
export const DELETE_PHRASES = [
  'delete',
  'remove',
  'erase',
  'wipe',
  'destroy',
  'deactivate',
  'close account',
  'close my account',
  'cancel account',
  'cancel my account',
  'cancel subscription',
  'cancel my subscription',
  'cancel membership',
  'cancel my membership',
];
/** "Clear" deletes data only with a data word in the same name ("Clear history"), never alone. */
const CLEAR_PHRASES = ['clear'];
/** Words that name data people store: the target a deletion must name, in its name or its form. */
export const DATA_WORDS = [
  'account',
  'profile',
  'message',
  'messages',
  'conversation',
  'conversations',
  'chat',
  'chats',
  'email',
  'emails',
  'inbox',
  'saved',
  'history',
  'card',
  'cards',
  'payment method',
  'payment methods',
  'address',
  'addresses',
  'file',
  'files',
  'photo',
  'photos',
  'picture',
  'pictures',
  'document',
  'documents',
  'data',
  'contact',
  'contacts',
  'post',
  'posts',
  'comment',
  'comments',
  'note',
  'notes',
  'project',
  'projects',
  'repository',
  'workspace',
  'subscription',
  'membership',
  'bookmark',
  'bookmarks',
  'upload',
  'uploads',
  'recording',
  'recordings',
  'backup',
  'backups',
  'everything',
];
/**
 * Words that make a removal low stakes or not about stored data: a basket line ("Remove" next to
 * one item, easily added again) and search or filter controls ("Clear all filters").
 */
const LOW_STAKES_WORDS = [
  'basket',
  'cart',
  'bag',
  'trolley',
  'quantity',
  'qty',
  'filter',
  'filters',
  'search',
  'selection',
  'sort',
];
/** Headings and titles of a step that asks to confirm a deletion ("Are you sure?"). */
const CONFIRM_STEP_WORDS = [...REVIEW_WORDS, 'are you sure'];
/** Labels of a field people type into to confirm ("Type DELETE to confirm", "Re-enter your password"). */
const TYPED_CONFIRM_WORDS = ['confirm', 'type', 're enter', 'retype', 'password'];
/** Names and text on the page after a deletion that offer it back (G99, G164: a grace period). */
const RESTORE_WORDS = [
  'undo',
  'restore',
  'recover',
  'reactivate',
  'reopen',
  'undelete',
  'cancel',
  'revert',
  'changed your mind',
  'change your mind',
  'keep my account',
  'keep your account',
  'bring back',
  'log back in',
  'sign back in',
  'trash',
  'recycle bin',
  'recently deleted',
  'deleted items',
];
/** Words that, just before a phrase, say the opposite ("can't undo", "no way to restore"). */
const NEGATIONS = new Set(['not', 'cannot', 't', 'no', 'never', 'unable', 'nothing']);
/** Words before a phrase read for a negation. */
const NEGATION_REACH = 3;

/**
 * True when `ws` holds one of `phrases` as whole words in a row, with none of the three words
 * before it a negation ("You can restore it" yes, "You can't restore it" and "no way to restore"
 * no). Pure, linear in the words for each phrase.
 */
export function hasPlainPhrase(ws: readonly string[], phrases: readonly string[]): boolean {
  return phrases.some((phrase) => {
    const p = phrase.split(' ');
    for (let i = 0; i + p.length <= ws.length; i++) {
      if (!p.every((w, j) => ws[i + j] === w)) continue;
      let negated = false;
      for (let k = Math.max(0, i - NEGATION_REACH); k < i; k++) {
        if (NEGATIONS.has(ws[k] as string)) negated = true;
      }
      if (!negated) return true;
    }
    return false;
  });
}

/** The first of `DATA_WORDS` in `ws`, or undefined. Pure. */
const dataWordIn = (ws: readonly string[]): string | undefined =>
  DATA_WORDS.find((w) => hasPhrase(ws, [w]));

/**
 * The submit control of a form that deletes stored data, with why, or undefined (3.3.4's data
 * case). The control's name must hold a deleting phrase as whole words (`DELETE_PHRASES`, also
 * commit-like) and name the data, or the form's text must ("Delete" in a form that says "Deleting
 * your account removes..."). "Clear" needs the data in its own name. Search forms, the fields
 * outside any form, script buttons (`type="button"`), basket lines and filter controls never
 * count. Pure.
 */
export function deletionOf(form: PageForm): { submit: FormControl; signal: string } | undefined {
  if (form.search || form.selector === 'body') return undefined;
  for (const submit of form.controls) {
    if (submit.kind !== 'submit' || !isCommitLikeName(submit.name)) continue;
    const name = words(submit.name);
    const clears = !hasPhrase(name, DELETE_PHRASES) && hasPhrase(name, CLEAR_PHRASES);
    if (!clears && !hasPhrase(name, DELETE_PHRASES)) continue;
    if (hasPhrase(name, LOW_STAKES_WORDS)) continue;
    const named = dataWordIn(name);
    if (named) return { submit, signal: `the deleting name ${quote(submit.name)}` };
    if (clears) continue;
    const text = wordsOf(form.text.slice(0, FORM_TEXT_CHARS));
    if (hasPhrase(text, LOW_STAKES_WORDS)) continue;
    const said = dataWordIn(text);
    if (said) return { submit, signal: `${quote(submit.name)} in a form about ${quote(said)}` };
  }
  return undefined;
}

/**
 * Why the page with a deletion already asks people to confirm it, or undefined: the page is a
 * confirmation step (a "Confirm", "Review" or "Are you sure" heading or title), the form has a
 * confirmation checkbox ("I understand this can't be undone", G155), a field people type into to
 * confirm (a password, "Type DELETE to confirm"), or the markup asks to confirm on press. Pure.
 */
export function deletionConfirmOf(
  page: Pick<PageFormView, 'title' | 'heading'>,
  form: PageForm,
  submit: FormControl,
): string | undefined {
  for (const [what, text] of [
    ['main heading', page.heading],
    ['title', page.title],
  ] as const) {
    if (hasPhrase(words(text), CONFIRM_STEP_WORDS)) return `the ${what} ${quote(text)}`;
  }
  const box = confirmBoxOf(form);
  if (box) return `the checkbox ${quote(box.name)}`;
  const typed = form.fields.find(
    (f) =>
      f.rendered &&
      f.editable &&
      (f.type === 'password' ||
        (!SKIPPED_TYPES.has(f.type) && hasPhrase(words(f.label), TYPED_CONFIRM_WORDS))),
  );
  if (typed) return `the field ${quote(typed.label || typed.type)}`;
  if (form.confirms || submit.confirms) return 'a confirm prompt in the markup';
  return undefined;
}

/**
 * Why the page after a deletion is a safeguard, or undefined: it is a confirmation step (a
 * confirmation heading or title, "Are you sure" in its text, a confirmation checkbox, or a
 * deleting form that asks to confirm, so the deletion happens there), or it offers the data back
 * (an undo, restore or cancel control, or text such as "You can restore your account within 30
 * days" that no "can't" or "no" turns around). A list page with more delete buttons, which a
 * deletion often returns to, is no confirmation step on its own. Pure.
 */
export function deletionSafeguardAfter(
  next: Pick<PageFormView, 'title' | 'heading' | 'controls' | 'forms' | 'text'>,
): string | undefined {
  for (const [what, text] of [
    ['main heading', next.heading],
    ['title', next.title],
  ] as const) {
    if (hasPhrase(words(text), CONFIRM_STEP_WORDS)) return `the ${what} ${quote(text)}`;
  }
  for (const form of next.forms) {
    const box = confirmBoxOf(form);
    if (box) return `the checkbox ${quote(box.name)}`;
    const deletion = deletionOf(form);
    if (deletion && deletionConfirmOf(next, form, deletion.submit))
      return `the confirmation form with ${quote(deletion.submit.name)}`;
  }
  const text = wordsOf((next.text ?? '').slice(0, FORM_TEXT_CHARS));
  if (hasPhrase(text, ['are you sure'])) return 'the question "Are you sure" in the page text';
  const controls = [...next.controls, ...next.forms.flatMap((f) => f.controls)];
  const back = controls.find(
    (c) =>
      (c.kind === 'link' || c.kind === 'button' || c.kind === 'submit') &&
      hasPlainPhrase(words(c.name), RESTORE_WORDS),
  );
  if (back) return `the control ${quote(back.name)}`;
  if (hasPlainPhrase(text, RESTORE_WORDS)) return 'a way to restore the data in the page text';
  return undefined;
}

/** What the 3.3.4 question says was looked for, for a deletion. */
export const DELETION_SAFEGUARDS_LOOKED_FOR = [
  'on this page: a confirmation heading ("Are you sure?"), a confirmation checkbox, a field to type a word or password to confirm, or a confirm prompt in the markup',
  'on the next page: a confirmation step, or an undo, restore or cancel control',
  'on the next page: a grace period in the text ("You can restore your account within 30 days")',
];

/** The 3.3.4 question for a deletion on `page` whose next step is `next`. Pure. */
function deletionFinding(
  page: PageFormView,
  next: PageFormView,
  form: PageForm,
  deletion: { submit: FormControl; signal: string },
): Finding {
  const name = quote(deletion.submit.name);
  const after = stepName(next);
  return createFinding({
    ruleId: errorPreventionMissingRule.id,
    wcag: errorPreventionMissingRule.wcag,
    tier: errorPreventionMissingRule.tier,
    confidence: 0.5,
    engine: RUNNER_ENGINE,
    page: { url: page.url, state: page.state, viewport: page.viewport },
    target: { selector: deletion.submit.selector },
    message: `Pressing ${name} looks like it deletes data people stored (${deletion.signal}), and neither this page nor the next one (${after}) asks people to confirm it, offers an undo, restore or cancel control, or says the data can be restored for a time. People who press the wrong control or misread it (often people with motor, reading or cognitive disabilities) can lose their data with no way to get it back (${UNDERSTANDING_334}).`,
    question: `Pressing ${name} looks like it deletes stored data from this page, and the next page (${after}) shows no confirmation step, no undo, restore or cancel control and no time to restore it. A confirmation dialog that opens on press counts. Can people confirm the deletion before it happens, or reverse it afterwards?`,
    fix: errorPreventionMissingRule.fix,
    evidence: {
      data: {
        kind: 'deletion' satisfies ErrorPreventionKind,
        form: form.selector,
        submit: deletion.submit.name.slice(0, TEXT_CHARS),
        signal: deletion.signal,
        nextPage: next.url,
        ...(next.state !== 'default' ? { nextState: next.state } : {}),
        lookedFor: DELETION_SAFEGUARDS_LOOKED_FOR,
      },
    },
  });
}

// Flows: what the recording pressed between two scan steps ------------------------------------

/**
 * A control a recorded flow pressed (a `click`, or Enter or Space on a target) between two `scan`
 * steps: the names its target and the live run gave it, and its CSS selector when the target was
 * one. Only compared, never reported.
 */
export interface FlowPress {
  names: string[];
  selector?: string;
}

/** Keys that activate the focused control. */
const ACTIVATING_KEYS = new Set(['Enter', 'Space', ' ']);

/**
 * The controls the flow's steps after `from` and before `to` pressed (step numbers from 0, as
 * `onScan` and `onControl` give them), with the names the live run read (`seen`). Pure.
 */
export function flowPressesBetween(
  steps: readonly FlowStep[],
  from: number,
  to: number,
  seen: ReadonlyMap<number, FlowControlSeen> = new Map(),
): FlowPress[] {
  const out: FlowPress[] = [];
  for (let k = from + 1; k < to && k < steps.length; k++) {
    const step = steps[k] as FlowStep;
    let target;
    if (step.do === 'click') target = step.target;
    else if (step.do === 'press' && step.target && ACTIVATING_KEYS.has(step.key))
      target = step.target;
    else continue;
    const own =
      'name' in target
        ? target.name
        : 'text' in target
          ? target.text
          : 'label' in target
            ? target.label
            : undefined;
    const names = [own, seen.get(k)?.name].map((n) => (n ?? '').trim()).filter((n) => n.length > 0);
    out.push({ names, ...('css' in target ? { selector: target.css } : {}) });
  }
  return out;
}

/**
 * True when one of `pressed` is `submit`: the same CSS selector, or a name whose words equal the
 * control's, or hold them, or are held by them ("Delete" for "Delete my account"). Pure.
 */
export function pressedControl(pressed: readonly FlowPress[], submit: FormControl): boolean {
  const own = words(submit.name);
  if (!own.length) return pressed.some((p) => p.selector === submit.selector);
  const phrase = own.join(' ');
  return pressed.some(
    (p) =>
      p.selector === submit.selector ||
      p.names.some((n) => {
        const ws = words(n);
        return ws.length > 0 && (hasPhrase(ws, [phrase]) || hasPhrase(own, [ws.join(' ')]));
      }),
  );
}

/** A form's address with its numbers taken out, so per-row addresses (/messages/12/delete) match. */
const rowAction = (action: string): string => (action ? action.replace(/[0-9]+/g, '#') : '');

/**
 * True when the page has the deleting control `submit` in two or more forms: list rows ("Delete"
 * beside each message), told apart by the same name or the same address once its numbers are
 * taken out. Pure.
 */
export function repeatedDeletion(page: Pick<PageFormView, 'forms'>, form: PageForm): boolean {
  const deletion = deletionOf(form);
  if (!deletion) return false;
  const name = words(deletion.submit.name).join(' ');
  const action = rowAction(form.action);
  let count = 0;
  for (const other of page.forms) {
    const d = deletionOf(other);
    if (!d) continue;
    if (words(d.submit.name).join(' ') === name || (action && rowAction(other.action) === action))
      count++;
  }
  return count >= 2;
}

/**
 * The 3.3.4 question for a commitment or a deletion on `page` whose next step is `next`, or
 * undefined when either page offers a safeguard (see the module comment). A form is read as a
 * deletion first (`deletionOf`), else as a financial or legal commitment (`commitOf`). `only`,
 * when given, is the one form of the page that leads to `next` (in a scan); otherwise every form
 * of the page is a candidate (in a flow). A deletion is judged in a scan only when its control
 * isn't repeated in other forms of the page (list rows), and in a flow only when the recording
 * pressed it between the two steps (`pressed`): otherwise the next step isn't its result. Pure.
 */
export function errorPreventionFinding(
  page: PageFormView,
  next: PageFormView,
  only?: PageForm,
  pressed?: readonly FlowPress[],
): Finding | undefined {
  const pageReview = reviewOf(page);
  for (const form of only ? [only] : page.forms) {
    const deletion = deletionOf(form);
    if (deletion) {
      if (
        only ? repeatedDeletion(page, form) : !pressed || !pressedControl(pressed, deletion.submit)
      )
        continue;
      if (deletionConfirmOf(page, form, deletion.submit)) continue;
      if (deletionSafeguardAfter(next)) return undefined;
      return deletionFinding(page, next, form, deletion);
    }
    if (pageReview) continue;
    const commit = commitOf(form);
    if (!commit || confirmBoxOf(form)) continue;
    if (reviewOf(next) || reversalOf(next)) return undefined;
    const name = quote(commit.submit.name);
    const after = stepName(next);
    return createFinding({
      ruleId: errorPreventionMissingRule.id,
      wcag: errorPreventionMissingRule.wcag,
      tier: errorPreventionMissingRule.tier,
      confidence: 0.5,
      engine: RUNNER_ENGINE,
      page: { url: page.url, state: page.state, viewport: page.viewport },
      target: { selector: commit.submit.selector },
      message: `Pressing ${name} submits a financial or legal commitment (${commit.signal}), and neither this page nor the next one (${after}) offers a review step, a confirmation checkbox, or a way to cancel or change the submission. People who mistype or press the wrong control can be charged or bound by a mistake they can't catch (${UNDERSTANDING_334}).`,
      question: `Pressing ${name} commits a payment or agreement from this page, and the next page (${after}) shows no cancel, undo or change control. Can people review and correct the details before the submission is final, confirm it, or reverse it afterwards?`,
      fix: errorPreventionMissingRule.fix,
      evidence: {
        data: {
          kind: 'commitment' satisfies ErrorPreventionKind,
          form: form.selector,
          submit: commit.submit.name.slice(0, TEXT_CHARS),
          signal: commit.signal,
          nextPage: next.url,
          ...(next.state !== 'default' ? { nextState: next.state } : {}),
          lookedFor: SAFEGUARDS_LOOKED_FOR,
        },
      },
    });
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Joining the pages
// ---------------------------------------------------------------------------------------------

/** Views with one per page (the first read of each address), at most `MAX_PAGES`. */
function uniquePages(views: readonly PageFormView[]): PageFormView[] {
  const seen = new Set<string>();
  const out: PageFormView[] = [];
  for (const v of views) {
    const key = pageKey(v.url);
    if (seen.has(key) || out.length >= MAX_PAGES) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

/**
 * The journey findings for the pages of one scan: each page a form leads to (its action, or a
 * link inside it) is the next step of the page the form is on. 3.3.7 on the later page (from the
 * first earlier page, in scan order, whose form it repeats), 3.3.4 on the page with the
 * commitment or deletion. Pure.
 */
export function formJourneyFindings(views: readonly PageFormView[]): Finding[] {
  const pages = uniquePages(views);
  const out: Finding[] = [];
  for (const later of pages) {
    for (const earlier of pages) {
      if (earlier === later) continue;
      const hit = repeatedFields(earlier, later, (form) => formLeadsTo(form, later.url));
      if (!hit) continue;
      if (reuseOptionOf(later)) break;
      const earlierForm = earlier.forms.find((f) =>
        f.fields.some((field) => field.selector === hit.fields[0]?.earlier),
      ) as PageForm;
      out.push(redundantEntryFinding(earlier, earlierForm, later, hit.form, hit.fields));
      break;
    }
  }
  for (const page of pages) {
    for (const form of page.forms) {
      // List rows (a "Delete" beside each message) are never the deletion a page leads with.
      if (deletionOf(form) ? repeatedDeletion(page, form) : !commitOf(form)) continue;
      const next = pages.find(
        (p) => p !== page && pageKey(p.url) !== pageKey(page.url) && formLeadsTo(form, p.url),
      );
      if (!next) continue;
      const finding = errorPreventionFinding(page, next, form);
      if (finding) out.push(finding);
      break;
    }
  }
  return out;
}

/**
 * The journey findings for the `scan` steps of one recorded flow run, in the flow's order: the
 * flow gives the journey, so no form has to lead from one step to the next. 3.3.7 compares each
 * step with every earlier step; 3.3.4 takes the next `scan` step as the step after the commitment.
 * `pressed[i]`, when given, lists the controls the recording pressed between step `i` and the
 * next (`flowPressesBetween`): a deletion is judged only when one of them is its control. Pure.
 */
export function flowFormJourneyFindings(
  steps: readonly PageFormView[],
  pressed: readonly (readonly FlowPress[] | undefined)[] = [],
): Finding[] {
  const list = steps.slice(0, MAX_PAGES);
  const out: Finding[] = [];
  list.forEach((later, i) => {
    for (const earlier of list.slice(0, i)) {
      const hit = repeatedFields(earlier, later);
      if (!hit) continue;
      if (reuseOptionOf(later)) break;
      const earlierForm = earlier.forms.find((f) =>
        f.fields.some((field) => field.selector === hit.fields[0]?.earlier),
      ) as PageForm;
      out.push(redundantEntryFinding(earlier, earlierForm, later, hit.form, hit.fields));
      break;
    }
  });
  list.forEach((page, i) => {
    const next = list[i + 1];
    if (!next) return;
    const finding = errorPreventionFinding(page, next, undefined, pressed[i] ?? []);
    if (finding) out.push(finding);
  });
  return out;
}

/** The journey pass after every page of a scan: `findings`, then the journey findings. Pure. */
export function formJourneyPass(
  findings: readonly Finding[],
  views: readonly PageFormView[],
): Finding[] {
  return [...findings, ...formJourneyFindings(views)];
}
