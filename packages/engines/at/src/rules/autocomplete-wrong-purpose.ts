import type { RuleMeta, Tier } from '@clear-a11y/core';
import { normalizeLabel, whole, words } from '../lib/input-purpose-words.js';
import {
  inferPurposeDetail,
  purposeLanguages,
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
  /**
   * `likely` when people read the purpose (label, group, options); `needs-review` when only code
   * says it, or when the label is too vague to say whether it asks for the whole or a part.
   */
  tier: Tier;
  source: PurposeSource;
  /**
   * Why a token that usually fits doesn't here: the field asks for the whole (a full name, a whole
   * address, a number with its country code) and the token names only a part of it, or the label
   * may ask for the whole and nothing else in the form asks for the rest.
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
 * language has no word list (lang="pl"): the words may mean something else there. A token for a
 * part of the purpose is reported only when the field clearly asks for the whole (`wholeAsked`),
 * and asked about (`needs-review`) when a vague label may ask for the whole and no other field in
 * the form asks for the rest (`vagueWhole`).
 */
export function detectWrongPurpose(input: AutocompleteInput): WrongPurpose | undefined {
  const found = purposeToken(input.autocomplete);
  if (!found) return undefined;
  const guess = inferPurposeDetail(input);
  if (!guess) return undefined;
  if (!guess.accepts.includes(found)) return wrong(input, guess, found);
  // A part of the purpose usually fits, unless the field clearly asks for the whole.
  const whole = wholeAsked(input, guess);
  if (whole?.parts.includes(found)) return wrong(input, guess, found, whole.reason);
  const vague = vagueWhole(input, guess, found);
  return vague ? { ...wrong(input, guess, found, vague), tier: 'needs-review' } : undefined;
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

/**
 * Labels that ask for the whole name in one field ("Full name", "First and last name"), per
 * language. Matched on the normalized label (lower case, no accents).
 */
const WHOLE_NAME: Readonly<Record<string, RegExp>> = {
  en: words(
    'full name',
    'name in full',
    '(first|given) (and|&) (last|family) names?',
    'name (and|&) surname',
  ),
  de: words(
    'vollstandiger name',
    'vor- und (nach|zu)name',
    'vorname und (nach|zu)name',
    '(nach|zu)name und vorname',
  ),
  fr: words('nom complet', 'nom (et|&) prenoms?', 'prenoms? (et|&) nom'),
  es: words('nombre completo', 'nombres? y apellidos?'),
  nl: words('volledige naam', 'voor- en achternaam', 'voornaam en achternaam'),
  it: words('nome completo', 'nome (e|&) cognome', 'cognome (e|&) nome', 'nominativo'),
  pt: words('nome completo', 'nome e sobrenome', 'nome e apelidos?'),
};
const NAME_PARTS = [
  'given-name',
  'additional-name',
  'family-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
];

const ADDRESS_LINES = ['address-line1', 'address-line2', 'address-line3'];

/** Words that ask for a phone number with its country code, per language. */
const INTERNATIONAL: Readonly<Record<string, RegExp>> = {
  en: words(
    'international',
    'country (dialling |dialing |calling )?code',
    '(dialling|dialing|calling) code',
  ),
  de: words('international(e|en|er)?', '(lander|landes) ?vorwahl'),
  fr: words('international(e|es|aux)?', 'indicatif (du pays|pays|international)'),
  es: words('internacional(es)?', 'prefijo (internacional|del pais)', 'codigo (de|del) pais'),
  nl: words('internationa(al|le)', 'landcode', 'landnummer'),
  it: words('internazional(e|i)', 'prefisso (internazionale|del paese)'),
  pt: words(
    'internaciona(l|is)',
    'codigo (do|de) pais',
    'indicativo( do pais| internacional)?',
    'ddi',
  ),
};
/** Words that turn the ask around or soften it ("Do not include the country code"), per language. */
const NOT_ASKED: Readonly<Record<string, RegExp>> = {
  en: words(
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
  ),
  de: words(
    'nicht',
    'kein(e|en)?',
    'ohne',
    'optional',
    'freiwillig',
    'weglassen',
    '(falls|wenn) (vorhanden|notig|zutreffend)',
  ),
  fr: words(
    'ne',
    'pas',
    'sans',
    'sauf',
    'aucun(e)?',
    'jamais',
    'facultatif',
    'optionnel(le)?',
    'si (besoin|necessaire)',
  ),
  es: words(
    'no',
    'sin',
    'nunca',
    'excepto',
    'salvo',
    'opcional',
    'omit(e|a|ir)',
    'si (es necesario|procede)',
  ),
  nl: words(
    'niet',
    'geen',
    'zonder',
    'nooit',
    'behalve',
    'optioneel',
    'weglaten',
    'indien (nodig|van toepassing)',
  ),
  it: words(
    'non',
    'senza',
    'mai',
    'tranne',
    'escluso',
    'facoltativo',
    'opzionale',
    'omettere',
    'se (necessario|applicabile)',
  ),
  pt: words(
    'nao',
    'sem',
    'nunca',
    'exceto',
    'opcional',
    'facultativo',
    'omitir',
    'se (necessario|aplicavel)',
  ),
};
const NATIONAL_PARTS = ['tel-national', 'tel-local'];

/** Lower case, no accents, straight apostrophes; bounded, with no words dropped. */
const plain = (s: string | undefined) =>
  (s ?? '')
    .slice(0, MAX_TEXT)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

/** The word lists to read a field with, among those that have one (its language, then English). */
const listsFor = <T>(
  lists: Readonly<Record<string, T>>,
  input: Pick<AutocompleteInput, 'lang' | 'label'>,
): T[] =>
  purposeLanguages(input.lang, input.label.slice(0, MAX_TEXT))
    .map((l) => lists[l])
    .filter((x): x is T => x !== undefined);

/**
 * When the field asks for a whole and the tokens that name only a part of it don't fit, even
 * though they fit the same purpose elsewhere (a "Full name" field split into first and last name
 * fields is fine; one "Full name" field with given-name fills in only the first name). Labels and
 * hints are read in the field's language (English, German, French, Spanish, Dutch, Italian or
 * Portuguese) and then in English; anything less clear stays accepted:
 * - A label that names the whole name ("Full name", "First and last name", "Vor- und Nachname",
 *   "Nom et prénom", "Nombre y apellidos", "Volledige naam", "Nome e cognome", "Nome completo"):
 *   given-name, additional-name and family-name are parts. A plain "Name" or "Your name" is not
 *   clear enough (see `vagueWhole`).
 * - A multi-line text area for the street address: address-line1, -line2 and -line3 are single
 *   lines (street-address is the whole street address, over several lines).
 * - A phone field whose label or hint asks for the country code ("For international numbers
 *   include the country code", "Mit Ländervorwahl", "Avec l'indicatif pays"): tel-national and
 *   tel-local leave it out. A hint that says not to include it, or that it is optional, asks
 *   nothing.
 */
export function wholeAsked(
  input: Pick<AutocompleteInput, 'type' | 'label' | 'description' | 'lang'>,
  guess: Pick<PurposeGuess, 'token' | 'source'>,
): { parts: readonly string[]; reason: string } | undefined {
  if (guess.token === 'name' && guess.source === 'label') {
    const label = normalizeLabel(input.label.slice(0, MAX_TEXT));
    if (listsFor(WHOLE_NAME, input).some((re) => re.test(label)))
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
    const asking = listsFor(INTERNATIONAL, input);
    const notAsking = listsFor(NOT_ASKED, input);
    const asks = [plain(input.label), plain(input.description)].some(
      (t) => asking.some((re) => re.test(t)) && !notAsking.some((re) => re.test(t)),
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

/**
 * Labels that are only "address", per language: they don't say whether they ask for the whole
 * street address or its first line ("Billing address - first line" and "Street" say which).
 */
const VAGUE_ADDRESS: Readonly<Record<string, RegExp>> = {
  en: whole('(your |home |street |postal |billing |shipping |delivery )?address'),
  de: whole('(ihre |deine )?(adresse|anschrift)'),
  fr: whole('(votre )?adresse( postale)?'),
  es: whole('(tu |su )?(direccion( postal)?|domicilio)'),
  nl: whole('(uw |je )?adres'),
  it: whole('(il tuo )?indirizzo'),
  pt: whole('(o )?(seu )?(endereco|morada)'),
};
const NAME_SIBLINGS = ['name', 'given-name', 'additional-name', 'family-name'];
const ADDRESS_SIBLINGS = ['street-address', ...ADDRESS_LINES];

/**
 * The needs-review path for a part on a vague label: the label may ask for the whole, and no
 * other field in the form asks for the rest, so the browser may fill in only part of what the
 * person means to give. Returns the reason to ask, or undefined.
 * - A label that names the name without saying whole or part ("Name", "Your name", "Ihr Name",
 *   "Seu nome") with given-name, additional-name or family-name, in a form with no other name
 *   field. A form that also asks for the family name has split the name, so a part fits.
 * - A one-line field labelled only "Address" (in any of the languages) with address-line1, -line2
 *   or -line3, in a form with no other address line.
 * Only asked when the caller knows the form's other fields (`formPurposes`).
 */
export function vagueWhole(
  input: Pick<AutocompleteInput, 'type' | 'label' | 'lang' | 'formPurposes'>,
  guess: Pick<PurposeGuess, 'token' | 'source'>,
  found: string,
): string | undefined {
  const others = input.formPurposes;
  if (!others || guess.source !== 'label') return undefined;
  if (guess.token === 'name' && NAME_PARTS.includes(found)) {
    if (others.some((t) => NAME_SIBLINGS.includes(t))) return undefined;
    return 'The label does not say whether it asks for the whole name or part of it, and no other field in the form asks for the rest of the name.';
  }
  if (
    guess.token === 'street-address' &&
    input.type !== 'textarea' &&
    ADDRESS_LINES.includes(found)
  ) {
    const label = normalizeLabel(input.label.slice(0, MAX_TEXT));
    if (!listsFor(VAGUE_ADDRESS, input).some((re) => re.test(label))) return undefined;
    if (others.some((t) => ADDRESS_SIBLINGS.includes(t))) return undefined;
    return 'The label does not say whether it asks for the whole street address or one line of it, and no other field in the form asks for the other lines.';
  }
  return undefined;
}
