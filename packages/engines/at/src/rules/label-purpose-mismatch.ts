import type { RuleMeta } from '@clear-a11y/core';
import {
  DATE_PARTS,
  LABEL_WORDS,
  NOT_PERSONAL,
  PHONE_PARTS,
  SOMEONE_ELSE,
  normalizeLabel,
} from '../lib/input-purpose-words.js';
import {
  attrPurpose,
  fitsType,
  inferPurposeDetail,
  mismatchLanguages,
  purposeLanguages,
  purposeToken,
  type AutocompleteInput,
} from './autocomplete-missing.js';

export const labelPurposeMismatchRule: RuleMeta = {
  id: 'at/label-purpose-mismatch',
  engine: 'engine-at',
  wcag: ['2.4.6'],
  tier: 'needs-review',
  title: "Field label doesn't say what its code says it is for",
  description:
    'The field\'s code says clearly what it is for (autocomplete="given-name", or a name or id such as "fname" or "dob"), but its short visible label names nothing of the kind: "Menu" on a first name field, "Info:" on a date of birth. People read the label, not the code, so they may not know what to enter, and a screen reader user hears only the label. The code can be wrong instead of the label, so a person decides. A label that names a different purpose (a "Phone" label with autocomplete="email") is at/autocomplete-wrong-purpose.',
  fix: 'Make the label say what to enter ("First name", "Date of birth"). If the label is right and the code is wrong, fix the autocomplete token or the name.',
};

/** Purposes an autocomplete token claims clearly enough to compare with the label. */
const FROM_TOKEN = new Set([
  'name',
  'given-name',
  'additional-name',
  'family-name',
  'nickname',
  'username',
  'new-password',
  'current-password',
  'one-time-code',
  'email',
  'tel',
  'tel-national',
  'tel-country-code',
  'tel-area-code',
  'tel-local',
  'tel-extension',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
  'postal-code',
  'cc-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
]);

/**
 * Purposes a `name` or `id` claims clearly enough to compare with the label. Narrower than the
 * token list: ids such as "mobile-search", "email-subject" or "billing-address" name a purpose
 * word without asking for it, so only name parts and birth dates count ("fname", "dob").
 */
const FROM_ATTRS = new Set(['given-name', 'additional-name', 'family-name', 'bday']);

/** Labels longer than this describe the field in their own words ("Where should we send the receipt?"). */
const MAX_WORDS = 3;

const SPLIT_PARTS = (token: string) => token.startsWith('bday') || token.startsWith('cc-exp');

/** The words of a token that a label may use ("given-name" -> given, name; "username" -> name). */
function tokenWords(token: string): string[] {
  const parts = token.split('-').filter((w) => w.length > 2 && w !== 'exp' && w !== 'csc');
  return token.endsWith('name') ? [...parts, 'name'] : parts;
}

/** True when the field's group question (its legend), read as a label, names the purpose. */
function groupNames(input: Omit<AutocompleteInput, 'passwordFields'>, purpose: string): boolean {
  if (!input.group?.trim()) return false;
  const read = inferPurposeDetail({
    type: input.type,
    label: input.group,
    name: '',
    id: '',
    ...(input.lang ? { lang: input.lang } : {}),
  });
  return read?.source === 'label' && read.accepts.includes(purpose);
}

export interface LabelPurposeMismatch {
  /** The purpose the code claims. */
  purpose: string;
  /** Where the code says it: the autocomplete token, or the name/id. */
  from: 'autocomplete' | 'attr';
}

/**
 * Pure analysis for at/label-purpose-mismatch (2.4.6). Reports a field when:
 * - its code claims a purpose clearly (an autocomplete token, or for name parts and birth dates
 *   its name or id), and the field's type can hold it;
 * - its label is short (at most three words) and has letters, in a language and script we have
 *   purpose words for (Arabic, Dutch, English, French, German, Hebrew, Spanish): a label in any
 *   other language may name the purpose in words we don't know, so it is never reported;
 * - the label and its group name no purpose of their own (a different one is
 *   at/autocomplete-wrong-purpose), the group's question (fieldset legend) doesn't name the
 *   claimed one ("Digit 1" under "Code from your text message"), the label and group are not
 *   about someone else or a service setting, use no word
 *   of the purpose ("Display name" fits `name`), and are not a date or phone part ("Day",
 *   "Extension").
 */
export function detectLabelPurposeMismatch(
  input: Omit<AutocompleteInput, 'passwordFields'>,
): LabelPurposeMismatch | undefined {
  const label = normalizeLabel(input.label);
  if (!/\p{L}/u.test(label) || label.split(' ').length > MAX_WORDS) return undefined;

  const token = purposeToken(input.autocomplete);
  const fromAttrs = token ? undefined : attrPurpose(input);
  const claim = token
    ? FROM_TOKEN.has(token)
      ? { purpose: token, from: 'autocomplete' as const }
      : undefined
    : fromAttrs && FROM_ATTRS.has(fromAttrs)
      ? { purpose: fromAttrs, from: 'attr' as const }
      : undefined;
  if (!claim || !fitsType(claim.purpose, input.type)) return undefined;

  // A label we can't read (a language or script with no word list) may well name the purpose:
  // only a person can tell, and the label's own words are all they have.
  const langs = mismatchLanguages(input.lang, input.label);
  if (!langs) return undefined;

  // The label (or its group) names a purpose: the same one, or a different one that
  // at/autocomplete-wrong-purpose reports. So does a field type that disagrees with the token.
  const said = inferPurposeDetail({ ...input, name: '', id: '' });
  if (said && (said.source !== 'type' || !said.accepts.includes(claim.purpose))) return undefined;
  // The group's question can name the purpose for fields labelled only by their part: "Digit 1"
  // in a fieldset "Code from your text message" is one box of a one-time code.
  if (groupNames(input, claim.purpose)) return undefined;
  // With no language given, a purpose word in any other list counts too ("Achternaam").
  const read = new Set(purposeLanguages(input.lang, input.label));
  for (const l of langs) {
    if (read.has(l)) continue;
    if ((LABEL_WORDS[l] ?? []).some((w) => w.pattern.test(label))) return undefined;
  }

  const group = normalizeLabel(input.group ?? '');
  if (NOT_PERSONAL.test(label)) return undefined;
  if (langs.some((l) => SOMEONE_ELSE[l]?.test(label) || SOMEONE_ELSE[l]?.test(group)))
    return undefined;

  const words = new Set(label.split(/[\s/-]/).filter(Boolean));
  if (tokenWords(claim.purpose).some((w) => words.has(w))) return undefined;
  for (const l of langs) {
    const date = DATE_PARTS[l];
    if (
      date &&
      SPLIT_PARTS(claim.purpose) &&
      [date.day, date.month, date.year].some((re) => re.test(label))
    )
      return undefined;
    const phone = PHONE_PARTS[l];
    if (
      phone &&
      claim.purpose.startsWith('tel') &&
      Object.values(phone).some((re) => re.test(label))
    )
      return undefined;
  }
  return claim;
}
