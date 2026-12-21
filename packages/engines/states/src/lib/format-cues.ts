/**
 * Pure readers for the format rules form text states ("at least 8 characters", "DD/MM/YYYY",
 * "include a number", "for example 27 3 2007"), used by states/format-cue-missing. English
 * wording only. No browser I/O here.
 *
 * `isFormatHint` is a small local cousin of engine-at's `isHintText` (engines never import each
 * other). Moving one shared copy into `@clear-a11y/core` waits on a maintainer decision (#201).
 *
 * Every pattern here is linear: single spaces, bounded counts and no nested or overlapping
 * quantifiers, and every input is cut to `MAX_TEXT` characters first (page text is untrusted).
 */

/** Longest text read, per call. Labels, hints and error messages are short. */
export const MAX_TEXT = 600;

export type FormatRuleKind = 'length' | 'date' | 'format' | 'charset' | 'example';

/** One rule a text states about the value a field takes. */
export interface FormatRule {
  kind: FormatRuleKind;
  /** What the rule is about: the number for `length`, the character class for `charset`. */
  detail: string;
  /** The words of the text that state it, for the message. */
  phrase: string;
}

/** Lower case, one space between words, curly apostrophes straightened, cut to `MAX_TEXT`. */
export function normalize(text: string): string {
  return text
    .slice(0, MAX_TEXT * 2)
    .replace(/\u2019/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, MAX_TEXT);
}

// "8 characters", "8-digit", "16 digits", "8 or more characters", "6 letters".
const LENGTH =
  /\b(\d{1,3})(?:-| )(?:or more |or fewer |or less )?(characters?|digits?|letters?|numbers?|chars?)\b/g;
// "dd/mm/yyyy", "mm/yy", "yyyy-mm-dd", "dd mm yyyy", "dd.mm.yyyy".
const DATE_TEMPLATE = /\b(?:dd|mm|yy|yyyy)([/. -])(?:dd|mm|yy|yyyy)(?:\1(?:dd|mm|yy|yyyy))?\b/;
// A written date: "27/03/2007", "27 3 2007", "2007-03-27", "03/27".
const DATE_DIGITS = /\b\d{1,4}[/. -]\d{1,2}(?:[/. -]\d{2,4})?\b/;
// "in the format ...", "use the format ...", "format: ...".
const FORMAT_WORDS = /\b(?:in|use|using|with) the (?:format|pattern)\b|\bformat: /;
// "digits only", "only numbers", "letters and spaces only", "no spaces".
const ONLY =
  /\b(?:(digits|numbers|numerals|letters)(?: and spaces)? only|only (digits|numbers|numerals|letters))\b/;
const NO_SPACES = /\b(?:no|without) spaces\b/;
// "a number", "one capital letter", "at least one symbol": the class a password rule asks for.
const NEEDS_CLASS =
  /\b(?:a|an|one|1|at least one) (number|digit|numeral|uppercase letter|upper-case letter|capital letter|capital|lowercase letter|lower-case letter|symbol|special character|punctuation mark)\b/g;
const ASKS = /\b(?:contains?|includes?|have|has|with|use|using|needs?)\b/;
// The start of an example; what follows (up to the sentence end) is the example itself.
const EXAMPLE_START = /\b(?:for example|for instance|such as)\b|\be\.g\b/g;

/** The character class a word names: `digit`, `upper`, `lower`, `symbol`, `letter` or `space`. */
export function charClass(word: string): string {
  const w = word.toLowerCase();
  if (/^(number|numbers|digit|digits|numeral|numerals)$/.test(w)) return 'digit';
  if (/^(uppercase|upper-case|capital)/.test(w)) return 'upper';
  if (/^(lowercase|lower-case)/.test(w)) return 'lower';
  if (/^(symbol|special|punctuation)/.test(w)) return 'symbol';
  if (/^letters?$/.test(w)) return 'letter';
  return 'space';
}

/** Words that name each character class, to find it in the text shown before the input. */
const CLASS_WORDS: Record<string, RegExp> = {
  digit: /\b(?:numbers?|digits?|numerals?|0-9)\b/,
  upper: /\b(?:upper-?case|capitals?|capital letters?|a-z)\b/,
  lower: /\b(?:lower-?case|a-z)\b/,
  symbol: /\b(?:symbols?|special characters?|punctuation)\b/,
  letter: /\b(?:letters?|a-z)\b/,
  space: /\bspaces?\b/,
};

/** The examples a text gives after "for example", "such as" or "e.g." (each up to 40 characters). */
export function examplesIn(text: string): string[] {
  const t = normalize(text);
  const out: string[] = [];
  for (const m of t.matchAll(EXAMPLE_START)) {
    const rest = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 60);
    // Skip the separator ("for example, ", "e.g. ") and stop at the end of the sentence.
    let i = 0;
    while (
      i < rest.length &&
      (rest[i] === ' ' || rest[i] === ',' || rest[i] === ':' || rest[i] === '.')
    )
      i++;
    let end = i;
    while (end < rest.length && end - i < 40) {
      const c = rest[end];
      if (c === ';' || c === ')' || (c === '.' && (rest[end + 1] ?? ' ') === ' ')) break;
      end++;
    }
    const example = rest.slice(i, end).trim();
    if (example) out.push(example);
  }
  return out;
}

/** True when the text gives an example value with a digit or a date in it ("for example, AB1 2CD"). */
function hasFormatExample(text: string): boolean {
  return examplesIn(text).some((e) => /\d/.test(e) || DATE_TEMPLATE.test(e));
}

/** The format rules a text states. Requirements that name no rule ("Enter your name") give none. */
export function formatRulesIn(text: string): FormatRule[] {
  const t = normalize(text);
  if (!t) return [];
  const rules: FormatRule[] = [];
  for (const m of t.matchAll(LENGTH)) {
    rules.push({ kind: 'length', detail: m[1]!, phrase: m[0] });
  }
  const template = DATE_TEMPLATE.exec(t);
  if (template) rules.push({ kind: 'date', detail: template[0], phrase: template[0] });
  else {
    const format = FORMAT_WORDS.exec(t);
    if (format) rules.push({ kind: 'format', detail: 'format', phrase: format[0].trim() });
  }
  const only = ONLY.exec(t);
  if (only) {
    rules.push({ kind: 'charset', detail: charClass(only[1] ?? only[2] ?? ''), phrase: only[0] });
  }
  const spaces = NO_SPACES.exec(t);
  if (spaces) rules.push({ kind: 'charset', detail: 'space', phrase: spaces[0] });
  if (ASKS.test(t)) {
    for (const m of t.matchAll(NEEDS_CLASS)) {
      rules.push({ kind: 'charset', detail: charClass(m[1]!), phrase: m[0] });
    }
  }
  if (!template) {
    const example = examplesIn(t).find((e) => /\d/.test(e));
    if (example) rules.push({ kind: 'example', detail: example, phrase: example });
  }
  const seen = new Set<string>();
  return rules.filter((r) => {
    const key = `${r.kind}|${r.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What a field showed before anything was typed or submitted. */
export interface ShownBefore {
  /** Visible label, hint and nearby text, and the visible text of what aria-describedby names. */
  text: string;
  /** The placeholder, shown while the field is empty. */
  placeholder: string;
}

/** True when the placeholder shows a value or a template (it has a digit, or reads "DD/MM/YYYY"). */
function placeholderShowsFormat(placeholder: string): boolean {
  const p = normalize(placeholder);
  return /\d/.test(p) || DATE_TEMPLATE.test(p);
}

/** True when `n` appears in the text as a whole number ("8" in "8 or more", not in "18"). */
function hasNumber(text: string, n: string): boolean {
  return text.split(/\D+/).includes(n);
}

/** True when the text shown before input already gives `rule` (the same number, class or format). */
export function ruleShown(rule: FormatRule, before: ShownBefore): boolean {
  const t = normalize(before.text);
  switch (rule.kind) {
    case 'length':
      return hasNumber(t, rule.detail);
    case 'date':
    case 'format':
      return (
        DATE_TEMPLATE.test(t) ||
        DATE_DIGITS.test(t) ||
        hasFormatExample(t) ||
        FORMAT_WORDS.test(t) ||
        placeholderShowsFormat(before.placeholder)
      );
    case 'charset':
      return (CLASS_WORDS[rule.detail] ?? CLASS_WORDS['space']!).test(t);
    case 'example':
      return hasFormatExample(t) || placeholderShowsFormat(before.placeholder);
  }
}

/**
 * The rules the error messages state that nothing shown before the submit gave. Empty when the
 * errors name no rule ("Enter your name") or the label, hint or placeholder said it already.
 */
export function rulesOnlyInError(errorTexts: readonly string[], before: ShownBefore): FormatRule[] {
  const seen = new Set<string>();
  const out: FormatRule[] = [];
  for (const text of errorTexts) {
    for (const rule of formatRulesIn(text)) {
      const key = `${rule.kind}|${rule.detail}`;
      if (seen.has(key) || ruleShown(rule, before)) continue;
      seen.add(key);
      out.push(rule);
    }
  }
  return out;
}

/**
 * Wording that gives instructions about a value: an example, a format, a length or a character
 * rule. A local cousin of engine-at's `isHintText` (see the file comment).
 */
const FORMAT_HINT =
  /\b(?:for example|for instance|such as|format|must|should|only|at least|at most|up to|no more than|exactly|characters?|digits?|letters?|starts? with|ends? with)\b|\be\.g\b/;

/** True when the text reads like an instruction about the value's format. */
export function isFormatHint(text: string): boolean {
  const t = normalize(text);
  return t.length >= 4 && (FORMAT_HINT.test(t) || DATE_TEMPLATE.test(t));
}

/** What the engine knows about a field, to tell whether it expects a format. */
export interface FormatField {
  /** `input` type, or `textarea`. */
  type: string;
  pattern?: string;
  minLength?: number;
  /** The autocomplete attribute. */
  autocomplete: string;
  /** The field's id and name attributes, joined. */
  idName: string;
  /** Its visible label text. */
  label: string;
}

/** The kind of format a field expects, and why the engine thinks so. */
export type ExpectedFormat =
  | { kind: 'pattern'; pattern: string }
  | { kind: 'date'; from: 'autocomplete' | 'name' | 'label' }
  | { kind: 'length'; minLength: number };

const TEXT_TYPES = new Set(['', 'text', 'search', 'tel', 'url', 'email', 'password']);
const DATE_AUTOCOMPLETE = new Set(['bday', 'cc-exp']);
const DATE_WORDS =
  /\b(?:date|dob|birthday|birth date|birthdate|date of birth|expiry|expiration|exp date|expires|valid from|valid until|start date|end date)\b/;
const DATE_PART = /\b(?:day|month|year|dd|mm|yy|yyyy)\b/;

/** "dateOfBirth", "date_of_birth", "dob-input" to "date of birth", "dob input". */
function words(idName: string): string {
  return normalize(
    idName
      .slice(0, 200)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[-_.:[\]]/g, ' '),
  );
}

/**
 * The format a field expects, or undefined. Only fields whose own markup proves a format: a
 * `pattern` on a text field, a free-text date (a text field named or autocompleted as a date;
 * native date inputs and separate day, month and year boxes show their own format), or a password
 * with a `minlength`. Phone, postcode and card fields without a pattern are left to the
 * post-submit check, because many of them take any format.
 */
export function expectedFormat(field: FormatField): ExpectedFormat | undefined {
  const type = field.type.toLowerCase();
  if (!TEXT_TYPES.has(type) && type !== 'textarea') return undefined;
  if (field.pattern && type !== 'textarea') return { kind: 'pattern', pattern: field.pattern };
  if (type === 'password') {
    return field.minLength !== undefined && field.minLength > 1
      ? { kind: 'length', minLength: field.minLength }
      : undefined;
  }
  if (type !== '' && type !== 'text') return undefined;
  const tokens = field.autocomplete.toLowerCase().split(/\s+/);
  if (tokens.some((t) => DATE_AUTOCOMPLETE.has(t))) return { kind: 'date', from: 'autocomplete' };
  const label = normalize(field.label);
  const name = words(field.idName);
  // A box for one part of a date ("Day", "bday-month") shows its format by itself.
  if (DATE_PART.test(label) && !DATE_WORDS.test(label)) return undefined;
  if (DATE_WORDS.test(label)) return { kind: 'date', from: 'label' };
  if (DATE_WORDS.test(name) && !DATE_PART.test(name)) return { kind: 'date', from: 'name' };
  return undefined;
}

/** True when the text shown before input gives the format `expected` asks for. */
export function formatShown(expected: ExpectedFormat, before: ShownBefore): boolean {
  const t = normalize(before.text);
  switch (expected.kind) {
    case 'date':
      return (
        DATE_TEMPLATE.test(t) ||
        DATE_DIGITS.test(t) ||
        hasFormatExample(t) ||
        FORMAT_WORDS.test(t) ||
        placeholderShowsFormat(before.placeholder)
      );
    case 'length':
      return hasNumber(t, String(expected.minLength)) || isFormatHint(t);
    case 'pattern':
      return isFormatHint(t) || placeholderShowsFormat(before.placeholder);
  }
}
