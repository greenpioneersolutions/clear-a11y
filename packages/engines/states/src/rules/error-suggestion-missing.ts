import type { RuleMeta } from '@clear-a11y/core';
import { expectedFormat, formatRulesIn, normalize } from '../lib/format-cues.js';

export const errorSuggestionMissingRule: RuleMeta = {
  id: 'states/error-suggestion-missing',
  engine: 'engine-states',
  wcag: ['3.3.3'],
  tier: 'needs-review',
  title: 'Error message does not say how to fix the input',
  description:
    'A field whose code states what it accepts (a type such as email or number, a pattern, a range, a length) shows an error that only says something is wrong, such as "Invalid date" or "This field is not valid". It names no format, example, range or length, so people have to guess what the form wants. People with cognitive or learning disabilities, and screen reader users who cannot scan the page for clues, lose the most time.',
  fix: 'Say in the error message what to enter: "Enter the date as DD/MM/YYYY", "Enter an email address in the correct format, like name@example.com", "Enter a number from 1 to 8". Keep the field\'s hint, and link the message with aria-describedby (or aria-errormessage).',
};

/** What the engine knows about a field, from its own markup. */
export interface SuggestionField {
  /** `input` type, or `textarea`. */
  type: string;
  pattern?: string;
  min?: string;
  max?: string;
  minLength?: number;
  maxLength?: number;
  step?: string;
  /** The autocomplete attribute. */
  autocomplete: string;
  /** The field's id and name attributes, joined. */
  idName: string;
  /** Its visible label text (without any error text inside the label). */
  label: string;
}

export type ConstraintKind = 'pattern' | 'range' | 'length' | 'step' | 'type' | 'date';

/** What the field's own code says it accepts. */
export interface Constraint {
  kind: ConstraintKind;
  /** Words for it in a message: `a pattern (pattern="[0-9]{5}")`, `a number from 1 to 8`. */
  words: string;
}

const PATTERN_TYPES = new Set(['', 'text', 'search', 'tel', 'url', 'email']);
const TEXT_TYPES = new Set(['', 'text', 'search', 'tel', 'url', 'email', 'textarea']);
const RANGE_TYPES = new Set(['number', 'range', 'date', 'time', 'month', 'week', 'datetime-local']);
const TYPE_WORDS: Record<string, string> = {
  email: 'an email address',
  url: 'a web address',
  number: 'a number',
  date: 'a date',
  time: 'a time',
  month: 'a month',
  week: 'a week',
  'datetime-local': 'a date and time',
};

/** Longest attribute value quoted in a message. */
const MAX_ATTR = 60;
const cut = (s: string) => (s.length > MAX_ATTR ? `${s.slice(0, MAX_ATTR)}…` : s);

/**
 * Pure: what the field's own markup says it accepts, or undefined when nothing does. In order: a
 * `pattern`, a `min`/`max` on a number or date field, a `minlength`, a `step`, a type
 * that only takes one kind of value (email, url, number, date and time types), or a free-text
 * date field (as states/format-cue-missing reads it). Fields with none of these, and selects,
 * checkboxes and radio buttons, take any value the person chooses.
 */
export function knownConstraint(field: SuggestionField): Constraint | undefined {
  const type = field.type.toLowerCase();
  if (!TEXT_TYPES.has(type) && !RANGE_TYPES.has(type) && type !== 'password') return undefined;
  if (field.pattern && PATTERN_TYPES.has(type)) {
    return { kind: 'pattern', words: `a set pattern (pattern="${cut(field.pattern)}")` };
  }
  if (RANGE_TYPES.has(type) && type !== 'range' && (field.min || field.max)) {
    const what = TYPE_WORDS[type] ?? 'a value';
    const min = field.min ? cut(field.min) : '';
    const max = field.max ? cut(field.max) : '';
    const words =
      min && max
        ? `${what} from ${min} to ${max}`
        : min
          ? `${what} of at least ${min}`
          : `${what} of at most ${max}`;
    return {
      kind: 'range',
      words: `${words} (${[min && 'min', max && 'max'].filter(Boolean).join(' and ')})`,
    };
  }
  // A `maxlength` alone is not a constraint an error can be about: browsers stop typing at it, and
  // many sites put one on every field. It is named only beside a `minlength`.
  const minLength = field.minLength ?? 0;
  const maxLength = field.maxLength ?? 0;
  if (minLength > 0) {
    const words =
      maxLength > 0
        ? `${minLength} to ${maxLength} characters (minlength and maxlength)`
        : `at least ${minLength} characters (minlength="${minLength}")`;
    return { kind: 'length', words };
  }
  const step = (field.step ?? '').trim().toLowerCase();
  if (step && step !== 'any' && RANGE_TYPES.has(type) && type !== 'range') {
    return { kind: 'step', words: `a multiple of ${cut(step)} (step="${cut(step)}")` };
  }
  const what = TYPE_WORDS[type];
  if (what) return { kind: 'type', words: `${what} (type="${type}")` };
  const format = expectedFormat({
    type,
    autocomplete: field.autocomplete,
    idName: field.idName,
    label: field.label,
  });
  if (format?.kind === 'date') return { kind: 'date', words: 'a date typed as text' };
  return undefined;
}

/** "oneTimeCode", "otp_code" to "one time code", "otp code". */
function nameWords(idName: string): string {
  return normalize(
    idName
      .slice(0, 200)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[-_.:[\]]/g, ' '),
  );
}

const SECRET_AUTOCOMPLETE = new Set([
  'current-password',
  'new-password',
  'one-time-code',
  'cc-csc',
]);
const SECRET_WORDS =
  /\b(?:password|passcode|passphrase|pin|otp|one time|one-time|verification code|security code|auth code|authentication code|access code|cvv|cvc|csc|2fa|mfa|totp)\b/;

/**
 * Pure: a password, one-time code or card security code. Understanding 3.3.3 lets a form leave
 * the suggestion out where it would weaken security, so the rule never asks about these.
 */
export function isSecretField(field: SuggestionField): boolean {
  if (field.type.toLowerCase() === 'password') return true;
  const tokens = field.autocomplete.toLowerCase().split(/\s+/);
  if (tokens.some((t) => SECRET_AUTOCOMPLETE.has(t))) return true;
  return SECRET_WORDS.test(`${normalize(field.label)} ${nameWords(field.idName)}`);
}

// Words that say only that something is wrong. Literal alternatives, single spaces: linear.
const WRONG =
  /\b(?:invalid|not valid|isn't valid|not a valid|a valid|valid value|valid entry|valid input|incorrect|wrong|not correct|isn't correct|error|please check|check this|check the|check your|problem|not allowed|not accepted|not recognised|not recognized|unrecognised|unrecognized|unable to|failed|try again|bad|does not match|doesn't match|mismatch|not permitted|unacceptable|malformed|improper|illegal)\b/;

/** A prefix screen readers hear before a message ("Error: Enter your name"): not the message. */
const PREFIXES = ['error:', 'error -', 'error –', 'error —'];

/** The message without a leading "Error:" prefix. */
function withoutPrefix(t: string): string {
  for (const p of PREFIXES) {
    if (t.startsWith(`${p} `)) return t.slice(p.length + 1).trim();
  }
  return t;
}

/**
 * Pure: the message says something is wrong ("Invalid date", "This field is not valid", "Please
 * check this field", "Enter a valid email address"). A leading "Error:" prefix, which GOV.UK
 * forms put before every message for screen readers, doesn't count: "Error: Enter your email
 * address" says what to do.
 */
export function saysSomethingIsWrong(text: string): boolean {
  return WRONG.test(withoutPrefix(normalize(text)));
}

// Words that say the value itself is wrong ("Invalid date of birth", "Email address is not
// valid"). Narrower than WRONG: "error", "problem" or "please check" claim nothing about the value.
// Literal alternatives, single spaces: linear.
const INVALID_CLAIM =
  /\b(?:invalid|not valid|isn't valid|not a valid|incorrect|wrong|not correct|isn't correct|not recognised|not recognized|unrecognised|unrecognized|malformed|improper|illegal|does not match|doesn't match|unacceptable|not accepted|not allowed|not permitted)\b/;
// Words that say the value is missing, or what to put in the empty field ("Date of birth is
// required", "Enter a valid date"). Literal alternatives, single spaces: linear.
const MISSING_WORDS =
  /\b(?:required|mandatory|compulsory|obligatory|missing|blank|empty|enter|provide|give|add|fill in|fill out|complete|choose|select|tell us|needed|cannot be|can't be|must not be|left out)\b/;

/**
 * Pure: for a field the form was submitted with EMPTY, the message claims the value is invalid or
 * wrong ("Invalid date of birth", "Date of birth is not valid") and says nothing about it being
 * missing. A message that names the missing value ("Enter your date of birth", "Date of birth is
 * required", "Enter a valid date") is enough for an empty required field (Understanding 3.3.3 and
 * 3.3.1), so it doesn't count. A leading "Error:" prefix is ignored. Text is cut to 600 characters
 * and both patterns are literal alternations, so page text can't make it slow.
 */
export function claimsEmptyValueInvalid(text: string): boolean {
  const t = withoutPrefix(normalize(text)).slice(0, 600);
  return INVALID_CLAIM.test(t) && !MISSING_WORDS.test(t);
}

// Words that name a range, a limit or a direction to move the value in.
const RANGE_WORDS =
  /\b(?:between|at least|at most|no more than|no less than|no fewer than|fewer than|less than|more than|greater than|smaller than|larger than|up to|minimum|maximum|or more|or less|or fewer|or later|or earlier|too long|too short|too big|too small|too large|too high|too low|too early|too late|in the past|in the future|earlier than|later than|whole number|decimal|positive|negative)\b/;
// Words that name the characters a value is made of.
const CHAR_WORDS =
  /\b(?:characters?|digits?|letters?|numerals?|spaces?|symbols?|hyphens?|dashes?|punctuation|upper-?case|lower-?case|capitals?|alphanumeric|decimal places?)\b/;
// The parts of a date or time. Two different ones name a format ("day, month and year"); one
// alone is usually the field's own name ("Invalid day").
const DATE_PARTS = /\b(?:day|month|year|dd|mm|yy|yyyy|hh)\b/g;

function namesDateParts(t: string): boolean {
  return new Set(Array.from(t.matchAll(DATE_PARTS), (m) => m[0])).size >= 2;
}
const EXAMPLE_WORDS = /\b(?:for example|for instance|such as|e\.g|eg)\b/;
const WEB_WORDS = /\b(?:https?|www)\b|:\/\//;

/** "like name@example.com", "like AB12 CDE": "like" followed by a value with a digit or symbol. */
function likeExample(t: string): boolean {
  let from = 0;
  while (from < t.length) {
    const i = t.indexOf('like ', from);
    if (i < 0) return false;
    from = i + 5;
    if (i > 0 && t[i - 1] !== ' ' && t[i - 1] !== ',') continue; // "unlike"
    const next = t.slice(from, from + 60).split(' ')[0] ?? '';
    if (/[@\d./:]/.test(next) || /^["'\u201c\u2018]/.test(next)) return true;
  }
  return false;
}

const isWordChar = (c: string) => /[a-z0-9@]/.test(c);

/** The word without punctuation around it: `"0",` to `0`. Done by hand (no trailing `+$`). */
function bare(word: string): string {
  let a = 0;
  let b = word.length;
  while (a < b && !isWordChar(word[a]!)) a++;
  while (b > a && !isWordChar(word[b - 1]!)) b--;
  return word.slice(a, b);
}

/**
 * The text without the words it repeats from the field: the value typed into it ("'0' is not
 * valid") and its label ("Address line 2 is invalid"). Their digits don't name a rule.
 */
function withoutEcho(t: string, echoes: readonly string[]): string {
  let out = t;
  for (const echo of echoes) {
    const e = normalize(echo);
    if (e.length >= 3) out = out.split(e).join(' ');
    const word = bare(e);
    if (word && !word.includes(' ')) {
      out = out
        .split(' ')
        .filter((w) => bare(w) !== word)
        .join(' ');
    }
  }
  return out;
}

/**
 * Pure: the text names something about the value the field expects: a format or template
 * ("DD/MM/YYYY", "in the format"), an example ("for example 27 3 2007", "like name@example.com"),
 * a number (a range, a length, an example), a range or limit ("at least", "too long", "in the
 * past"), the characters allowed ("letters only", "digits"), the parts of a date, or the start of
 * a web address. `echoes` (the typed value, the field's label) are taken out first. Text is cut
 * to 600 characters and every pattern is linear, so page text can't make it slow.
 */
export function namesExpectedValue(text: string, echoes: readonly string[] = []): boolean {
  const t = withoutEcho(withoutPrefix(normalize(text)), echoes);
  if (!t.trim()) return false;
  if (/\d/.test(t) || t.includes('@')) return true;
  if (formatRulesIn(t).length > 0) return true;
  return (
    RANGE_WORDS.test(t) ||
    CHAR_WORDS.test(t) ||
    namesDateParts(t) ||
    EXAMPLE_WORDS.test(t) ||
    WEB_WORDS.test(t) ||
    likeExample(t)
  );
}

/** What the engine saw for one field with an error message. */
export interface ErrorSuggestionInput {
  field: SuggestionField;
  /** The error text tied to the field: new text in its own area, or what it references. */
  errorTexts: readonly string[];
  /** Other text shown with the field: its label, hint and nearby text, not the error. */
  shown: string;
  /** The value in the field when the error showed (typed by the engine, or sent back). */
  value?: string;
  /**
   * The engine submitted the field empty. Then only a message that claims the value is invalid
   * counts ("Invalid date of birth"); one that names the missing value ("Date of birth is
   * required") already tells people what to do.
   */
  empty?: boolean;
}

export interface ErrorSuggestionHit {
  constraint: Constraint;
  /** The error text, spaces collapsed, at most 300 characters. */
  message: string;
}

/**
 * Pure check for states/error-suggestion-missing (WCAG 3.3.3): the field's code says what it
 * accepts, its error message says only that something is wrong, and neither the message nor the
 * label or hint next to it names anything about the expected value. Passwords and one-time codes
 * are left alone. `needs-review`: whether a message counts as a suggestion is a reading judgment.
 */
export function detectErrorSuggestionMissing(
  input: ErrorSuggestionInput,
): ErrorSuggestionHit | undefined {
  if (isSecretField(input.field)) return undefined;
  const constraint = knownConstraint(input.field);
  if (!constraint) return undefined;
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const raw of input.errorTexts) {
    const text = raw.slice(0, 1200).replace(/\s+/g, ' ').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    texts.push(text);
  }
  const message = texts.join(' ').slice(0, 300);
  if (!message || !saysSomethingIsWrong(message)) return undefined;
  if (input.empty && !claimsEmptyValueInvalid(message)) return undefined;
  const echoes = [input.value ?? '', input.field.label];
  if (namesExpectedValue(message, echoes)) return undefined;
  // The label or hint beside the field already gives the format: the fix is on screen.
  if (namesExpectedValue(input.shown, echoes)) return undefined;
  return { constraint, message };
}

/** The field in a message: its label in quotes, or its selector. */
function fieldWords(label: string, selector: string): string {
  const l = label.replace(/\s+/g, ' ').trim();
  return l ? `"${l.slice(0, 80)}"` : `\`${selector}\``;
}

/**
 * Message and question for a finding: after a submit (`typed` set; an empty string is a field the
 * engine left empty) or on page load.
 */
export function describeErrorSuggestionMissing(input: {
  hit: ErrorSuggestionHit;
  label: string;
  selector: string;
  typed?: string;
}): { message: string; question: string } {
  const field = fieldWords(input.label, input.selector);
  const said = `"${input.hit.message}"`;
  const expects = input.hit.constraint.words;
  if (input.typed === '') {
    return {
      message: `After the form is submitted with ${field} left empty, the error says ${said}. It says the value is invalid but not that it is missing, and names no format or example, although the field's code expects ${expects}. People have to guess what to enter.`,
      question: `The form was submitted with ${field} empty and showed ${said}, and the field's code expects ${expects}. Does that message tell people what to enter?`,
    };
  }
  if (input.typed !== undefined) {
    const typed = `"${input.typed.slice(0, 40)}"`;
    return {
      message: `After the form is submitted with ${typed} in ${field}, the error says ${said}. The field's code expects ${expects}, so the form knows what it wants, but the message names no format, example, range or length. People have to guess how to fix the value.`,
      question: `The form rejected ${typed} for ${field} with ${said}, and the field's code expects ${expects}. Does that message tell people how to fix it?`,
    };
  }
  return {
    message: `${field} is shown with the error ${said}. The field's code expects ${expects}, but the message names no format, example, range or length. People have to guess how to fix the value.`,
    question: `${field} shows the error ${said}, and the field's code expects ${expects}. Does that message tell people how to fix it?`,
  };
}
