import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  inferPurposeDetail,
  purposeToken,
  unsupportedLanguage,
  type AutocompleteInput,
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
}

const READ_BY_PEOPLE: readonly PurposeSource[] = ['label', 'group', 'options'];

/**
 * Pure analysis for at/autocomplete-wrong-purpose (WCAG failure F107): the field has a valid
 * purpose token, the label points to a purpose, and the token doesn't fit that purpose. Section
 * and contact tokens ("shipping", "billing", "work") are not compared; only the field name is.
 * A guess from the label is `likely`; a guess from the field type or name/id alone (the label says
 * nothing we can read) is `needs-review`. So is a guess from English words in a field whose
 * language has no word list (lang="it"): the words may mean something else there.
 */
export function detectWrongPurpose(input: AutocompleteInput): WrongPurpose | undefined {
  const found = purposeToken(input.autocomplete);
  if (!found) return undefined;
  const guess = inferPurposeDetail(input);
  if (!guess || guess.accepts.includes(found)) return undefined;
  const read = READ_BY_PEOPLE.includes(guess.source) && !unsupportedLanguage(input.lang);
  return {
    expected: guess.token,
    found,
    tier: read ? 'likely' : 'needs-review',
    source: guess.source,
  };
}
