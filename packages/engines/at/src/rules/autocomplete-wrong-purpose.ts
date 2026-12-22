import type { RuleMeta, Tier } from '@clear-a11y/core';
import { normalizeLabel, words } from '../lib/input-purpose-words.js';
import {
  inferPurposeDetail,
  purposeToken,
  unsupportedLanguage,
  type AutocompleteInput,
  type PurposeGuess,
  type PurposeSource,
} from './autocomplete-missing.js';

export const autocompleteWrongPurposeRule: RuleMeta = {
  id: 'at/autocomplete-wrong-purpose',
  engine: 'engine-at',
  wcag: ['1.3.5'],
  tier: 'likely',
  title: 'Autocomplete token names the wrong purpose',
  description:
    'A field has a valid autocomplete token, but the token names a different purpose from the one its label asks for (failure F107), for example autocomplete="email" on a "Phone number" field. Browsers fill in the wrong data and tools add the wrong icon, so people who rely on autofill must notice and correct it by hand.',
  fix: 'Change the token to the one that matches what the field asks for, for example autocomplete="tel" on a phone field. Keep section and contact prefixes such as "shipping", "billing" or "work" when they apply.',
};

export interface WrongPurpose {
  /** The token the field's label (or type, or name) points to. */
  expected: string;
  /** The token the field has. */
  found: string;
  /** `likely` when people read the purpose (label, group, options); `needs-review` when only code says it. */
  tier: Tier;
  source: PurposeSource;
  /**
   * Why a token that usually fits doesn't here: the field asks for the whole (a full name, a whole
   * address, a number with its country code) and the token names only a part of it.
   */
  reason?: string;
}

const READ_BY_PEOPLE: readonly PurposeSource[] = ['label', 'group', 'options'];

/**
 * Pure analysis for at/autocomplete-wrong-purpose (WCAG failure F107): the field has a valid
 * purpose token, the label points to a purpose, and the token doesn't fit that purpose. Section
 * and contact tokens ("shipping", "billing", "work") are not compared; only the field name is.
 * A guess from the label is `likely`; a guess from the field type or name/id alone (the label says
 * nothing we can read) is `needs-review`. So is a guess from English words in a field whose
 * language has no word list (lang="it"): the words may mean something else there. A token for a
 * part of the purpose is reported only when the field clearly asks for the whole (`wholeAsked`).
 */
export function detectWrongPurpose(input: AutocompleteInput): WrongPurpose | undefined {
  const found = purposeToken(input.autocomplete);
  if (!found) return undefined;
  const guess = inferPurposeDetail(input);
  if (!guess) return undefined;
  if (!guess.accepts.includes(found)) return wrong(input, guess, found);
  // A part of the purpose usually fits, unless the field clearly asks for the whole.
  const whole = wholeAsked(input, guess);
  return whole?.parts.includes(found) ? wrong(input, guess, found, whole.reason) : undefined;
}

function wrong(
  input: AutocompleteInput,
  guess: PurposeGuess,
  found: string,
  reason?: string,
): WrongPurpose {
  const read = READ_BY_PEOPLE.includes(guess.source) && !unsupportedLanguage(input.lang);
  return {
    expected: guess.token,
    found,
    tier: read ? 'likely' : 'needs-review',
    source: guess.source,
    ...(reason ? { reason } : {}),
  };
}

/** Labels and hints are read up to this many characters (they are page content). */
const MAX_TEXT = 500;

/** English labels that ask for the whole name in one field ("Full name", "First and last name"). */
const WHOLE_NAME = words(
  'full name',
  'name in full',
  '(first|given) (and|&) (last|family) names?',
  'name (and|&) surname',
);
const NAME_PARTS = [
  'given-name',
  'additional-name',
  'family-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
];

const ADDRESS_LINES = ['address-line1', 'address-line2', 'address-line3'];

/** English words that ask for a phone number with its country code. */
const INTERNATIONAL = words(
  'international',
  'country (dialling |dialing |calling )?code',
  '(dialling|dialing|calling) code',
);
/** Words that turn the ask around or soften it ("Do not include the country code"). */
const NOT_ASKED = words(
  'not',
  'no',
  'never',
  "don't",
  'dont',
  'without',
  'exclud(e|es|ing)',
  'omit',
  'leave out',
  'optional',
  'unless',
  'if (any|needed|applicable)',
);
const NATIONAL_PARTS = ['tel-national', 'tel-local'];

/** Lower case, no accents, straight apostrophes; bounded, with no words dropped. */
const plain = (s: string | undefined) =>
  (s ?? '')
    .slice(0, MAX_TEXT)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

/**
 * When the field asks for a whole and the tokens that name only a part of it don't fit, even
 * though they fit the same purpose elsewhere (a "Full name" field split into first and last name
 * fields is fine; one "Full name" field with given-name fills in only the first name). English
 * labels and hints only; anything less clear stays accepted:
 * - A label that names the whole name ("Full name", "First and last name"): given-name,
 *   additional-name and family-name are parts. A plain "Name" or "Your name" is not clear enough.
 * - A multi-line text area for the street address: address-line1, -line2 and -line3 are single
 *   lines (street-address is the whole street address, over several lines).
 * - A phone field whose label or hint asks for the country code ("For international numbers
 *   include the country code"): tel-national and tel-local leave it out. A hint that says not to
 *   include it, or that it is optional, asks nothing.
 */
export function wholeAsked(
  input: Pick<AutocompleteInput, 'type' | 'label' | 'description'>,
  guess: Pick<PurposeGuess, 'token' | 'source'>,
): { parts: readonly string[]; reason: string } | undefined {
  if (guess.token === 'name' && guess.source === 'label') {
    if (WHOLE_NAME.test(normalizeLabel(input.label.slice(0, MAX_TEXT))))
      return {
        parts: NAME_PARTS,
        reason: 'The label asks for the whole name in one field; the token names only part of it.',
      };
  }
  if (guess.token === 'street-address' && input.type === 'textarea')
    return {
      parts: ADDRESS_LINES,
      reason:
        'The field is a text area for the whole address; the token names only one line of it.',
    };
  if (guess.token === 'tel') {
    const asks = [plain(input.label), plain(input.description)].some(
      (t) => INTERNATIONAL.test(t) && !NOT_ASKED.test(t),
    );
    if (asks)
      return {
        parts: NATIONAL_PARTS,
        reason:
          'The label or hint asks for the number with its country code; the token names the number without it.',
      };
  }
  return undefined;
}
