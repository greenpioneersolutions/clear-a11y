import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  CARD_WORDS,
  DATE_PARTS,
  DOCUMENT_WORDS,
  GROUPS,
  HONORIFICS,
  LABEL_WORDS,
  NOT_PERSONAL,
  PHONE_PARTS,
  PURPOSE_LANGUAGES,
  SOMEONE_ELSE,
  normalizeLabel,
  type PurposeWord,
} from '../lib/input-purpose-words.js';

export const autocompleteMissingRule: RuleMeta = {
  id: 'at/autocomplete-missing',
  engine: 'engine-at',
  wcag: ['1.3.5'],
  tier: 'likely',
  title: 'Personal data field without an autocomplete token',
  description:
    'A field that asks for the user\'s own name, email, phone, address, birthday, password or card details has no autocomplete token that names its purpose (missing, empty or "on"; "off" is asked as a needs-review question). Browsers and assistive tools cannot fill it in or add familiar icons, so people with memory, motor or cognitive disabilities must type everything by hand.',
  fix: 'Add the matching HTML autofill token, for example autocomplete="email", "given-name", "tel", "postal-code", "current-password" or "cc-number".',
};

/** Autofill field names from the HTML standard (the last token of a valid autocomplete value). */
export const AUTOFILL_FIELDS = new Set([
  'name',
  'honorific-prefix',
  'given-name',
  'additional-name',
  'family-name',
  'honorific-suffix',
  'nickname',
  'username',
  'new-password',
  'current-password',
  'one-time-code',
  'organization-title',
  'organization',
  'street-address',
  'address-line1',
  'address-line2',
  'address-line3',
  'address-level4',
  'address-level3',
  'address-level2',
  'address-level1',
  'country',
  'country-name',
  'postal-code',
  'cc-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'cc-type',
  'transaction-currency',
  'transaction-amount',
  'language',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
  'sex',
  'url',
  'photo',
  'tel',
  'tel-country-code',
  'tel-national',
  'tel-area-code',
  'tel-local',
  'tel-local-prefix',
  'tel-local-suffix',
  'tel-extension',
  'email',
  'impp',
]);

/**
 * Field names that are not in WCAG 2.2 section 7 (Input Purposes for User Interface Components):
 * a missing token for them is not a 1.3.5 failure. `one-time-code` was added to HTML later, and
 * one-time codes are not information about the user.
 */
const NOT_IN_WCAG_LIST = new Set(['one-time-code']);

export interface AutocompleteInput {
  /** Lower-case element type: "text", "email", "tel", "password", "number", "month", "select"... */
  type: string;
  /** The field's accessible label text (label, aria-label/labelledby, placeholder). */
  label: string;
  /** `name` and `id` attributes. */
  name: string;
  id: string;
  /** The autocomplete attribute (the field's own, else its form's), or null when absent. */
  autocomplete: string | null;
  /** The question of the field's group: its fieldset legend or `role="group"` name. */
  group?: string;
  /**
   * The field's hint: the text of the elements its `aria-describedby` points to ("For
   * international numbers include the country code"). Only `detectWrongPurpose` reads it.
   */
  description?: string;
  /** The field's effective language (`lang` of the nearest ancestor), e.g. "de-DE". */
  lang?: string;
  /** Option texts, for a select. */
  options?: readonly string[];
  /** Password fields in the same form (two or more means a sign-up or change-password form). */
  passwordFields?: number;
  /**
   * For a field inside a web component's open shadow root: the autocomplete value written on the
   * component itself (`<my-input autocomplete="email">`), or null. The browser fills only the inner
   * field, so a token on the host that never reaches it identifies nothing.
   */
  hostAutocomplete?: string | null;
  /**
   * The purposes of the other fields in the same form (each one's token, else what it asks; see
   * `formPurposes`), when the caller knows them. Two answers depend on the form: an expiry date is
   * a card's only next to other card fields, and a short "Country" label is the user's own country
   * only next to other personal data (alone, it picks a store or a site). Left out, neither is
   * checked.
   */
  formPurposes?: readonly string[];
}

/** Where a purpose guess came from. Label, group and options are what people read; type and name/id are code. */
export type PurposeSource = 'label' | 'group' | 'options' | 'type' | 'attr';

export interface PurposeGuess {
  /** The autofill token a human auditor would expect. */
  token: string;
  source: PurposeSource;
  /** Every token that fits the field (the expected one first). */
  accepts: readonly string[];
}

const NAME_FAMILY = [
  'name',
  'honorific-prefix',
  'given-name',
  'additional-name',
  'family-name',
  'honorific-suffix',
  'nickname',
];
const CC_NAME = ['cc-name', 'cc-given-name', 'cc-additional-name', 'cc-family-name'];

/**
 * Tokens that also fit a field whose purpose is the key: a whole and its parts (a "Full name"
 * field with `given-name` is odd but not a different purpose), and identifiers that sign-in forms
 * legitimately mark as `username` (email, phone).
 */
const COMPATIBLE: Readonly<Record<string, readonly string[]>> = {
  name: [...NAME_FAMILY, ...CC_NAME],
  'cc-name': ['name', ...CC_NAME],
  'given-name': ['cc-given-name'],
  'family-name': ['cc-family-name'],
  'additional-name': ['cc-additional-name'],
  email: ['username'],
  tel: ['username', 'tel-national', 'tel-local'],
  'tel-national': ['tel', 'tel-local'],
  username: ['email', 'tel'],
  'street-address': ['address-line1', 'address-line2', 'address-line3'],
  'address-line1': ['street-address'],
  'address-level2': ['address-level3', 'address-level4'],
  country: ['country-name'],
  'country-name': ['country'],
  'cc-exp': ['cc-exp-month', 'cc-exp-year'],
  'cc-exp-month': ['cc-exp'],
  'cc-exp-year': ['cc-exp'],
  bday: ['bday-day', 'bday-month', 'bday-year'],
  'bday-day': ['bday'],
  'bday-month': ['bday'],
  'bday-year': ['bday'],
};

const guess = (
  token: string,
  source: PurposeSource,
  accepts: readonly string[] = [],
): PurposeGuess => ({
  token,
  source,
  accepts: [...new Set([token, ...accepts, ...(COMPATIBLE[token] ?? [])])],
});

/** The primary language subtag: "de-CH" -> "de"; '' when there is none. */
const primaryLanguage = (lang: string | undefined) =>
  (lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';

/** Word lists for labels written in a script only one of our languages uses. */
const SCRIPT_LANGUAGES: ReadonlyArray<readonly [script: RegExp, lang: string]> = [
  [/\p{Script=Arabic}/u, 'ar'],
  [/\p{Script=Hebrew}/u, 'he'],
];

/**
 * Word lists to read a label with: the field's language (if we have a list), then English. When
 * the field's language is English or not given, a label in Arabic or Hebrew script is read with
 * that list too (a form in another language on a page that doesn't mark it). A language with no
 * list gets English only: English words still count there ("E-Mail", "Website").
 */
export function purposeLanguages(lang: string | undefined, label = ''): string[] {
  const primary = primaryLanguage(lang);
  if (primary && primary !== 'en') return LABEL_WORDS[primary] ? [primary, 'en'] : ['en'];
  const byScript = SCRIPT_LANGUAGES.filter(([script]) => script.test(label)).map(([, l]) => l);
  return [...byScript, 'en'];
}

/** A letter in a script none of the word lists is written in (Cyrillic, Greek, CJK, Thai...). */
const UNREAD_SCRIPT = /(?=\p{L})[^\p{Script=Latin}\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** True when the field's language has no word list (lang="ja", lang="pl"). */
export function unsupportedLanguage(lang: string | undefined): boolean {
  const primary = primaryLanguage(lang);
  return primary !== '' && !LABEL_WORDS[primary];
}

/**
 * Word lists to decide that a label names no purpose, or undefined when we can't read the label
 * well enough to say so: the field's language has no list, or the label has letters in a script
 * no list is written in. With no language given, every list is tried: a label that names a
 * purpose in any of them is not a mismatch.
 */
export function mismatchLanguages(lang: string | undefined, label: string): string[] | undefined {
  if (unsupportedLanguage(lang) || UNREAD_SCRIPT.test(label)) return undefined;
  if (primaryLanguage(lang)) return purposeLanguages(lang, label);
  return [...PURPOSE_LANGUAGES.filter((l) => l !== 'en'), 'en'];
}

/** name/id read as words: "billing_postCode" -> "billing post code". */
const normalizeAttr = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A county in a name or id: no autofill token fits it. */
const COUNTY = /\bcounty\b/;

/** Purposes from name/id, used only when the field has no label. Code is written in English. */
const ATTR_PURPOSES: ReadonlyArray<readonly [token: string, pattern: RegExp]> = [
  ['one-time-code', /\b(otp|one ?time ?(pass)?code|verification ?code|2fa ?code)\b/],
  ['cc-name', /\b(cc ?name|card ?holder( ?name)?|cardholder)\b/],
  ['cc-number', /\b(cc ?num(ber)?|card ?num(ber)?|cardnumber|cc ?no)\b/],
  ['cc-exp-month', /\b(cc ?)?exp(iry|iration)? ?(month|mm)\b/],
  ['cc-exp-year', /\b(cc ?)?exp(iry|iration)? ?(year|yy(yy)?)\b/],
  ['cc-exp', /\b(cc ?exp|expir(y|ation)( ?date)?)\b/],
  ['cc-csc', /\b(cvc|cvv|csc|cc ?csc)\b/],
  ['email', /\be ?mail\b/],
  ['tel', /\b(phone|tel|telephone|mobile)\b/],
  ['given-name', /\b(first|given) ?name\b|\bfname\b/],
  ['additional-name', /\bmiddle ?name\b/],
  ['family-name', /\b(last|family) ?name\b|\blname\b|\bsurname\b/],
  ['nickname', /\bnick ?name\b/],
  ['username', /\buser ?name\b/],
  [
    'new-password',
    /\bnew ?password\b|\bpassword ?(confirm(ation)?|again|repeat|2)\b|\bconfirm ?password\b/,
  ],
  ['current-password', /\b(current|old) ?password\b/],
  ['organization-title', /\bjob ?title\b/],
  ['organization', /\b(company|organi[sz]ation)\b/],
  ['url', /\b(website|homepage)\b/],
  ['address-line2', /\baddress ?(line)? ?2\b/],
  ['street-address', /\b(street|address)( ?(line)? ?1)?\b/],
  ['address-level1', /\b(state|province)\b/],
  ['address-level2', /\b(city|town)\b/],
  ['postal-code', /\b(post ?code|postal|zip)\b/],
  ['country', /\bcountry\b/],
  ['bday', /\b(dob|bday|birth ?date|birthday)\b/],
  ['name', /^(full ?)?name$/],
];

/**
 * Purposes a typed field can hold. A number field holds only digits, a date field a date, a month
 * field a year and month, a URL field a web address (the HTML autofill control groups, widened for
 * digits that sites often put in number fields: card, postal and phone numbers). A label word that
 * names any other purpose is not what the field asks: "Most pages per website scan" on a number
 * field is a setting, not the user's website. Text, select, textarea, email, tel and password
 * fields hold free text, so every purpose fits them.
 */
const TYPE_FITS: Readonly<Record<string, ReadonlySet<string>>> = {
  number: new Set([
    'cc-number',
    'cc-csc',
    'cc-exp-month',
    'cc-exp-year',
    'bday-day',
    'bday-month',
    'bday-year',
    'postal-code',
    'one-time-code',
    'transaction-amount',
    'tel',
    'tel-country-code',
    'tel-national',
    'tel-area-code',
    'tel-local',
    'tel-local-prefix',
    'tel-local-suffix',
    'tel-extension',
  ]),
  date: new Set(['bday', 'cc-exp']),
  month: new Set(['cc-exp', 'bday']),
  url: new Set(['url', 'photo', 'impp']),
};

/** True when a field of this type can hold a value for the purpose. */
export function fitsType(token: string, type: string): boolean {
  return TYPE_FITS[type]?.has(token) ?? true;
}

const passwordToken = (input: Pick<AutocompleteInput, 'passwordFields'>) =>
  (input.passwordFields ?? 0) >= 2 ? 'new-password' : 'current-password';

/**
 * A field that is one part of a split question: a fieldset "Date of birth" with fields "Day",
 * "Month", "Year" (bday-day, bday-month, bday-year), "Expiry date" with "Month"/"Year", or
 * "Phone number" with "Country code", "Area code", "Number", "Extension".
 */
export function inferSplitPart(
  input: Pick<AutocompleteInput, 'type' | 'label' | 'group' | 'lang'>,
): PurposeGuess | undefined {
  const group = normalizeLabel(input.group ?? '');
  const label = normalizeLabel(input.label);
  if (!group) return undefined;
  for (const lang of purposeLanguages(input.lang, input.label)) {
    const g = GROUPS[lang];
    const date = DATE_PARTS[lang];
    const phone = PHONE_PARTS[lang];
    if (!g || !date || !phone) continue;
    // The field asks the group's whole question itself ("Date of birth" inside "Your details").
    if (g.bday.test(label) || g.exp.test(label) || g.tel.test(label)) continue;
    const bday = g.bday.test(group);
    if (bday || g.exp.test(group)) {
      const whole = bday ? 'bday' : 'cc-exp';
      const [day, month, year] = [date.day, date.month, date.year].map((re) => re.test(label));
      if (month && year) return guess(whole, 'group');
      if (day && bday) return guess('bday-day', 'group');
      if (month) return guess(`${whole}-month`, 'group');
      if (year) return guess(`${whole}-year`, 'group');
      if (!bday && input.type === 'month') return guess('cc-exp', 'group');
    }
    if (g.tel.test(group)) {
      if (phone.country.test(label)) return guess('tel-country-code', 'group');
      if (phone.area.test(label)) return guess('tel-area-code', 'group');
      if (phone.extension.test(label)) return guess('tel-extension', 'group');
      if (phone.number.test(label)) return guess('tel-national', 'group');
    }
  }
  return undefined;
}

/** A select whose options are titles (Mr, Mrs, Ms, Dr; Herr, Frau; M., Mme; Sr., Sra.). */
export function hasHonorificOptions(options: readonly string[] | undefined): boolean {
  const found = new Set(
    (options ?? [])
      .map((o) => normalizeLabel(o).replace(/\.$/, ''))
      .filter((o) => HONORIFICS.has(o)),
  );
  return found.size >= 2;
}

function fromWord(w: PurposeWord, input: Pick<AutocompleteInput, 'passwordFields'>): PurposeGuess {
  const passwords = w.accepts?.includes('new-password') && w.accepts.includes('current-password');
  return guess(passwords ? passwordToken(input) : w.token, 'label', w.accepts);
}

/** Card tokens other than the expiry: a form with one of them takes card payments. */
const CARD_TOKENS = new Set([
  'cc-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
  'cc-number',
  'cc-csc',
  'cc-type',
]);

/** Purposes that say nothing about whether a form collects the user's own details. */
const NOT_CONTEXT = (token: string) =>
  token.startsWith('cc-exp') ||
  token === 'one-time-code' ||
  token === 'country' ||
  token === 'country-name';

/** Labels of more words than this ask a question ("Which country do you live in?"). */
const SHORT_LABEL_WORDS = 3;

/**
 * True when what the label or group says fits the field's form:
 * - An expiry date ("Date of expiry", "Expiry date" with Month and Year) is a card's (cc-exp)
 *   only when the label or group names no document (a passport, a licence, an ID card) and, when
 *   the form is known, the label or group names the card or the form has other card fields.
 * - A short "Country" label alone among personal-data fields (a store finder, a region picker)
 *   picks something; it doesn't ask for the user's address. A longer question still counts.
 */
function fitsForm(g: PurposeGuess, input: Omit<AutocompleteInput, 'autocomplete'>): boolean {
  if (g.source !== 'label' && g.source !== 'group') return true;
  const said = `${normalizeLabel(input.label)} ${normalizeLabel(input.group ?? '')}`;
  if (g.token.startsWith('cc-exp')) {
    if (DOCUMENT_WORDS.test(said)) return false;
    if (!input.formPurposes || CARD_WORDS.test(said)) return true;
    return input.formPurposes.some((t) => CARD_TOKENS.has(t));
  }
  if ((g.token === 'country' || g.token === 'country-name') && input.formPurposes) {
    const short = normalizeLabel(input.label).split(' ').length <= SHORT_LABEL_WORDS;
    return !short || input.formPurposes.some((t) => !NOT_CONTEXT(t));
  }
  return true;
}

/**
 * The autofill purpose a human auditor would infer from the field, if any, and where it came
 * from. Reads, in order: the group question (split fields), title options, the label in the
 * field's language and then in English, the field type, and name/id when there is no label.
 * Only purposes the field's type can hold count (`fitsType`), and only purposes its form
 * supports (`fitsForm`: no card expiry on a passport form, no lone store-finder country).
 * Fields about someone else, and labels in a language with no word list that match nothing,
 * give no guess.
 */
export function inferPurposeDetail(
  input: Omit<AutocompleteInput, 'autocomplete'>,
): PurposeGuess | undefined {
  const g = readPurpose(input);
  return g && fitsForm(g, input) ? g : undefined;
}

/**
 * For each field, the purposes of the other fields in its form (`formKey`; fields outside any
 * form share ''): each one's own token, else what it asks without its form (`inferPurpose`).
 * Pass the result as `formPurposes`.
 */
export function formPurposes(
  fields: readonly (AutocompleteInput & { formKey: string })[],
): string[][] {
  const own = fields.map((f) => purposeToken(f.autocomplete) ?? inferPurpose(f));
  return fields.map((f, i) =>
    fields.flatMap((other, j) => {
      const t = own[j];
      return j !== i && other.formKey === f.formKey && t ? [t] : [];
    }),
  );
}

function readPurpose(input: Omit<AutocompleteInput, 'autocomplete'>): PurposeGuess | undefined {
  const label = normalizeLabel(input.label);
  const group = normalizeLabel(input.group ?? '');
  const langs = purposeLanguages(input.lang, input.label);
  const someoneElse = langs.map((l) => SOMEONE_ELSE[l]).filter((re) => re !== undefined);
  if (someoneElse.some((re) => re.test(label) || re.test(group))) return undefined;
  if (NOT_PERSONAL.test(label)) return undefined;

  const part = inferSplitPart(input);
  if (part && fitsType(part.token, input.type)) return part;
  if (hasHonorificOptions(input.options)) return guess('honorific-prefix', 'options');
  if (label) {
    for (const lang of langs) {
      for (const w of LABEL_WORDS[lang] ?? []) {
        if (w.types && !w.types.includes(input.type)) continue;
        if (!fitsType(w.token, input.type)) continue;
        if (w.pattern.test(label)) return fromWord(w, input);
      }
    }
  }
  if (input.type === 'email') return guess('email', 'type');
  if (input.type === 'tel') return guess('tel', 'type');
  const password =
    input.type === 'password'
      ? guess(passwordToken(input), 'type', ['current-password', 'new-password'])
      : undefined;
  if (label) return password;
  const fromAttrs = attrPurpose(input);
  return fromAttrs ? guess(fromAttrs, 'attr') : password;
}

/**
 * The purpose a field's `name` and `id` point to ("fname" -> given-name, "dob" -> bday), if any.
 * Code is written in English. Only purposes the field's type can hold count, and names of
 * service settings ("api-key", "server-address") and of a county ("address-county") point to none.
 */
export function attrPurpose(
  input: Pick<AutocompleteInput, 'name' | 'id' | 'type'>,
): string | undefined {
  const attrs = [input.name, input.id].map(normalizeAttr).filter(Boolean);
  if (attrs.some((a) => NOT_PERSONAL.test(a))) return undefined;
  // A county has no token (see the label words), and "address county" is not a street address.
  if (attrs.some((a) => COUNTY.test(a))) return undefined;
  for (const [token, pattern] of ATTR_PURPOSES) {
    if (fitsType(token, input.type) && attrs.some((a) => pattern.test(a))) return token;
  }
  return undefined;
}

/** The autofill purpose a human auditor would infer from the field, if any. */
export function inferPurpose(input: Omit<AutocompleteInput, 'autocomplete'>): string | undefined {
  return inferPurposeDetail(input)?.token;
}

/** The autofill field name of a value (its last token, ignoring "webauthn"), if it is one. */
export function purposeToken(autocomplete: string | null): string | undefined {
  const tokens = (autocomplete ?? '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const field = tokens.filter((t) => t !== 'webauthn').pop();
  return field !== undefined && AUTOFILL_FIELDS.has(field) ? field : undefined;
}

/** True when the value names a purpose (an autofill field name as its last token). */
export function hasPurposeToken(autocomplete: string | null): boolean {
  return purposeToken(autocomplete) !== undefined;
}

/** An invalid token (not empty, on or off) is axe's `autocomplete-valid`; not reported twice. */
const isUnsetOrGeneric = (autocomplete: string | null) =>
  ['', 'on', 'off'].includes((autocomplete ?? '').toLowerCase().trim());

/**
 * Pure analysis for at/autocomplete-missing: returns the expected token when the field collects
 * personal data and its autocomplete attribute is missing, empty, "on" or "off".
 */
export function detectAutocompleteMissing(input: AutocompleteInput): string | undefined {
  if (hasPurposeToken(input.autocomplete) || !isUnsetOrGeneric(input.autocomplete))
    return undefined;
  // What the field asks decides; the component's own token is the author's word when it is silent.
  const token = inferPurpose(input) ?? purposeToken(input.hostAutocomplete ?? null);
  return token && !NOT_IN_WCAG_LIST.has(token) ? token : undefined;
}

/**
 * True when a web component carries a purpose token (`<my-input autocomplete="email">`) but the
 * field inside its shadow root has none: the token never reaches the element the browser fills.
 */
export function tokenNotForwarded(
  input: Pick<AutocompleteInput, 'autocomplete' | 'hostAutocomplete'>,
): boolean {
  return hasPurposeToken(input.hostAutocomplete ?? null) && !hasPurposeToken(input.autocomplete);
}

/**
 * Tier for a missing token. `autocomplete="off"` is a needs-review question, not `likely`: "off"
 * removes the purpose, but some personal-data fields turn autofill off for a reason (see
 * docs/decisions/2026-12-20-autocomplete-off-is-a-needs-review-question.md). When the field's web
 * component names a purpose itself, "off" inside it is not a choice anyone made: `likely`.
 */
export function missingTokenTier(
  autocomplete: string | null,
  hostAutocomplete: string | null = null,
): Tier {
  if (hasPurposeToken(hostAutocomplete)) return 'likely';
  return (autocomplete ?? '').toLowerCase().trim() === 'off' ? 'needs-review' : 'likely';
}
