/**
 * Phone numbers written as text, for 3.2.6 Consistent Help (#506): Understanding 3.2.6 counts human
 * contact details such as a phone number as a help mechanism, and many sites show the number in
 * the header or footer without a `tel:` link.
 *
 * A hand-written scanner, not a regular expression, so page text can't make it slow (no
 * backtracking; each candidate is at most `MAX_CANDIDATE` characters and the text is capped at
 * `MAX_TEXT`). It accepts three shapes, chosen so dates, years, postcodes, prices, VAT and bank
 * numbers don't read as phone numbers:
 *
 * - **International:** "+" and 7 to 15 digits (E.164's limit), with spaces, dots, dashes, slashes
 *   or parentheses between groups: "+49 30 1234567", "+44 (0)20 7946 0958", "+33 1 23 45 67 89".
 *   A "(0)" trunk prefix after the country code is left out of the number.
 * - **National with a trunk prefix or area code in parentheses:** starts with "0" or "(", 9 to 12
 *   digits in at least two groups: "030 1234567", "01.23.45.67.89", "03-1234-5678", "(555) 123-4567".
 * - **North American:** groups of 3, 3 and 4 digits, or 1, 3, 3 and 4 starting with "1":
 *   "555-123-4567", "1-800-555-0199".
 *
 * A candidate must start and end at a word boundary: "DE123456789" and "12345678x" are not numbers.
 */

/** Characters of text looked at. */
const MAX_TEXT = 2000;
/** Characters of one number, separators included. */
const MAX_CANDIDATE = 32;
/** Numbers read from one text. */
const MAX_NUMBERS = 10;

/** Characters allowed between digit groups. */
const SEPARATORS = new Set([' ', '\u00a0', '\u2009', '\u202f', '-', '\u2010', '\u2011', '.', '/']);

/** Characters a run of digits can go on with. */
const RUN = new Set([...SEPARATORS, '(', ')', '+']);

const isDigit = (ch: string | undefined) => ch !== undefined && ch >= '0' && ch <= '9';
const WORD_CHAR = /[\p{L}\p{N}]/u;
const isWordChar = (ch: string | undefined) => ch !== undefined && WORD_CHAR.test(ch);

/** A phone number found in text. */
export interface PhoneMatch {
  /** The number as written ("+49 30 1234567"). */
  text: string;
  /**
   * The number as a `tel:` key, as `linkKey` keys a `tel:` link: "tel:" then "+" when written
   * and the digits ("tel:+49301234567"), so a number shown as text and a `tel:` link to it are
   * one help mechanism.
   */
  key: string;
}

interface Candidate {
  /** Index after the candidate's last character. */
  end: number;
  /** Digits, in order, without a "(0)" trunk prefix after "+". */
  digits: string;
  /** Digit counts of the groups. */
  groups: number[];
  /** Stopped at `MAX_CANDIDATE` in the middle of a number. */
  truncated: boolean;
}

/**
 * Reads one candidate starting at `start` ("+", "(" or a digit): digit groups with one separator,
 * or a parenthesized group, between them. It ends after the last digit or ")" outside parentheses
 * that it could read cleanly. Pure.
 */
function readCandidate(text: string, start: number): Candidate {
  const plus = text[start] === '+';
  const limit = Math.min(text.length, start + MAX_CANDIDATE);
  let digits = '';
  const groups: number[] = [];
  let group = 0;
  let inParen = false;
  let parenDigits = '';
  let prev: 'start' | 'digit' | 'separator' | 'open' | 'close' = 'start';
  let best: Candidate = { end: start, digits: '', groups: [], truncated: false };
  let j = plus ? start + 1 : start;
  for (; j < limit; j++) {
    const ch = text[j] as string;
    if (isDigit(ch)) {
      digits += ch;
      group++;
      if (inParen) parenDigits += ch;
      prev = 'digit';
    } else if (ch === '(') {
      // "+44(0)20 …" and "(030) 123": a group opens at the start, after a separator or a digit.
      if (inParen || prev === 'close') break;
      if (group) groups.push(group);
      group = 0;
      inParen = true;
      parenDigits = '';
      prev = 'open';
      continue;
    } else if (ch === ')') {
      if (!inParen || prev !== 'digit') break;
      inParen = false;
      // A "(0)" trunk prefix after a country code isn't dialled from abroad: leave it out.
      if (plus && parenDigits === '0' && groups.length > 0) digits = digits.slice(0, -1);
      else groups.push(group);
      group = 0;
      prev = 'close';
    } else if (SEPARATORS.has(ch)) {
      if (inParen || (prev !== 'digit' && prev !== 'close')) break;
      if (group) groups.push(group);
      group = 0;
      prev = 'separator';
      continue;
    } else break;
    if (!inParen)
      best = {
        end: j + 1,
        digits,
        groups: group ? [...groups, group] : [...groups],
        truncated: false,
      };
  }
  const next = text[j];
  best.truncated =
    j === limit &&
    limit < text.length &&
    (isDigit(next) ||
      next === '(' ||
      next === ')' ||
      (SEPARATORS.has(next as string) && isDigit(text[j + 1])));
  return best;
}

/** True when a candidate has one of the accepted shapes (see the module comment). Pure. */
function isPhoneShape(text: string, start: number, c: Candidate): boolean {
  const n = c.digits.length;
  if (text[start] === '+') return n >= 7 && n <= 15;
  if (text[start] === '(' || text[start] === '0')
    return n >= 9 && n <= 12 && (c.groups.length >= 2 || text[start] === '(');
  const g = c.groups.join(',');
  return g === '3,3,4' || (g === '1,3,3,4' && c.digits.startsWith('1'));
}

/**
 * The phone numbers in a text, in order (at most `MAX_NUMBERS`): "Call +49 30 1234567 or
 * 0800 123 4567" gives both. Pure; linear in the text, which is capped at `MAX_TEXT` characters.
 */
export function phoneNumbersIn(value: string): PhoneMatch[] {
  // NFKC: full-width digits and dashes ("０３－１２３４－５６７８") read as ASCII.
  const text = value.slice(0, MAX_TEXT).normalize('NFKC');
  const out: PhoneMatch[] = [];
  let i = 0;
  while (i < text.length && out.length < MAX_NUMBERS) {
    const ch = text[i];
    const starts =
      (ch === '+' && isDigit(text[i + 1])) || (ch === '(' && isDigit(text[i + 1])) || isDigit(ch);
    if (!starts || isWordChar(text[i - 1]) || text[i - 1] === '+') {
      i++;
      continue;
    }
    const c = readCandidate(text, i);
    if (c.end <= i) {
      i++;
      continue;
    }
    if (c.truncated) {
      // Too long to be one number: skip the rest of the run of digits and separators.
      let j = c.end;
      while (j < text.length && (isDigit(text[j]) || RUN.has(text[j] as string))) j++;
      i = j;
      continue;
    }
    if (!isWordChar(text[c.end]) && isPhoneShape(text, i, c)) {
      const plus = text[i] === '+' ? '+' : '';
      out.push({ text: text.slice(i, c.end), key: `tel:${plus}${c.digits}` });
    }
    i = c.end;
  }
  return out;
}
