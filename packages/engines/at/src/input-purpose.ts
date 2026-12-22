/**
 * The 1.3.5 input-purpose decisions as pure functions, with no browser or Playwright code, so
 * other layers can use them on what they read: the repo layer (`@clear-a11y/repo`) runs them on
 * JSX, Vue and Angular templates. Import from `@clear-a11y/engine-at/input-purpose`.
 */
export {
  AUTOFILL_FIELDS,
  attrPurpose,
  autocompleteMissingRule,
  detectAutocompleteMissing,
  fitsType,
  formPurposes,
  hasPurposeToken,
  inferPurpose,
  inferPurposeDetail,
  missingTokenTier,
  purposeToken,
  tokenNotForwarded,
  type AutocompleteInput,
  type PurposeGuess,
  type PurposeSource,
} from './rules/autocomplete-missing.js';
export {
  autocompleteWrongPurposeRule,
  detectWrongPurpose,
  type WrongPurpose,
} from './rules/autocomplete-wrong-purpose.js';
export {
  autocompleteConflictRule,
  detectTokenConflicts,
  parseAutofill,
  type AutofillDetail,
  type ConflictKind,
  type TokenConflict,
  type TokenField,
} from './rules/autocomplete-conflict.js';
