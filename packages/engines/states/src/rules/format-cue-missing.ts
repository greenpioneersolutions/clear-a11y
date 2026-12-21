import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  expectedFormat,
  formatShown,
  rulesOnlyInError,
  type ExpectedFormat,
  type FormatField,
  type FormatRule,
  type ShownBefore,
} from '../lib/format-cues.js';

export const formatCueMissingRule: RuleMeta = {
  id: 'states/format-cue-missing',
  engine: 'engine-states',
  wcag: ['3.3.2'],
  tier: 'needs-review',
  title: 'Expected format not shown before input',
  description:
    'A field expects a value in a set format (a date, a length, a pattern, the characters a password needs), but nothing on the page says so before someone types. Either the rule appears only in the error message after submitting, or the field carries a format the page never states. People have to guess, fail, and try again; people with cognitive disabilities and screen reader users lose the most time.',
  fix: 'Show the format next to the label before input, and link it with aria-describedby: "For example, 27 3 2007", "Must be at least 8 characters and include a number". Keep the same rule in the error message.',
};

export interface FormatOnlyInErrorInput {
  /** Text that appeared for the field after submitting (next to it, or in what it references). */
  errorTexts: readonly string[];
  /** What the field showed before the submit. */
  before: ShownBefore;
}

/**
 * Pure check for the post-submit half of states/format-cue-missing: the error message states a
 * rule (a length, a date format, a character class, an example value) that no text shown before
 * the submit gave. `likely`: the page itself says the rule exists.
 */
export function detectFormatOnlyInError(input: FormatOnlyInErrorInput): FormatRule[] {
  return rulesOnlyInError(input.errorTexts, input.before);
}

export interface FormatCueBeforeInput {
  field: FormatField;
  before: ShownBefore;
}

/**
 * Pure check for the pre-submit half of states/format-cue-missing: the field's markup expects a
 * format (a `pattern`, a free-text date, a password `minlength`) and no visible text, hint or
 * placeholder gives it. `needs-review`: a person decides whether the format really is required
 * (3.3.2 asks for instructions only where a specific format is needed).
 */
export function detectFormatCueBefore(input: FormatCueBeforeInput): ExpectedFormat | undefined {
  const expected = expectedFormat(input.field);
  if (!expected || formatShown(expected, input.before)) return undefined;
  return expected;
}

/** The tier of a states/format-cue-missing finding: `likely` when the error revealed the rule. */
export function formatCueTier(fromError: boolean): Tier {
  return fromError ? 'likely' : 'needs-review';
}

/** Words for a rule in a message: "a length of 8", "the date format dd/mm/yyyy". */
export function describeRule(rule: FormatRule): string {
  switch (rule.kind) {
    case 'length':
      return `"${rule.phrase}"`;
    case 'date':
      return `the date format "${rule.phrase}"`;
    case 'format':
      return 'a format';
    case 'charset':
      return `"${rule.phrase}"`;
    case 'example':
      return `the example "${rule.phrase}"`;
  }
}

/** Words for an expected format in a message. */
export function describeExpected(expected: ExpectedFormat): string {
  switch (expected.kind) {
    case 'pattern':
      return `a pattern (pattern="${expected.pattern.slice(0, 60)}")`;
    case 'date':
      return 'a date typed as text';
    case 'length':
      return `at least ${expected.minLength} characters (minlength="${expected.minLength}")`;
  }
}
