/**
 * The generic link phrases of `at/link-text-generic` (2.4.4), with no browser or Playwright code,
 * so other layers can use the same list on what they read: the repo layer (`@clear-a11y/repo`)
 * gives it to jsx-a11y's `anchor-ambiguous-text` in JSX. Import from
 * `@clear-a11y/engine-at/link-text`.
 */
export { GENERIC_LINK_TEXT, normalizeLinkText } from './rules/link-text-generic.js';
