import { createScreenshotMasking, type ScreenshotMasking } from '@clear-a11y/browser';
import { foldCase, MIN_REDACT_LENGTH, type RedactionSet } from '@clear-a11y/core';

/**
 * Longest page text matched in one piece. Longer texts (a whole page's text, joined) are matched
 * in overlapping windows, so a value anywhere in them is still found without one very long scan.
 */
export const SECRET_TEXT_WINDOW = 20_000;

/**
 * Whitespace, the separators pages put inside numbers and addresses (` - . ( ) /`), and invisible
 * characters that split text without showing: soft hyphen (U+00AD), zero-width space, non-joiner
 * and joiner (U+200B to U+200D), word joiner (U+2060) and the byte order mark (U+FEFF).
 */
const SEPARATORS = /[\s\-.()/\u00AD\u200B-\u200D\u2060\uFEFF]+/g;

/**
 * `text` case-folded with whitespace, separators and invisible characters removed, so `4242 4242 4242 4242`,
 * `(020) 7946-0000` or `jane` and `@x.com` laid out on two lines compare equal to the value as
 * typed. One character class under one quantifier: linear. Pure.
 */
export function compactText(text: string): string {
  return foldCase(text).replace(SEPARATORS, '');
}

/** Redaction's own matching, over windows of a long text. */
function redactionHit(redaction: Pick<RedactionSet, 'redact'>, text: string): boolean {
  const hit = (t: string) => redaction.redact(t) !== t;
  if (text.length <= SECRET_TEXT_WINDOW) return hit(text);
  // Windows overlap by half, and no value form is longer than half a window, so every match
  // lies whole inside one window. A value longer than that is still matched in its fields.
  const step = SECRET_TEXT_WINDOW / 2;
  for (let start = 0; start < text.length; start += step) {
    if (hit(text.slice(start, start + SECRET_TEXT_WINDOW))) return true;
    if (start + SECRET_TEXT_WINDOW >= text.length) break;
  }
  return false;
}

/**
 * A matcher for page text that shows a value of the redaction set: in any form the set redacts
 * (ignoring case, URL- and HTML-encoded, a cut-off start before an ellipsis), with runs of
 * whitespace read as one space, and with whitespace and separators (` - . ( ) /`) removed on both
 * sides, so a card number shown in groups or a phone number written with brackets is found. Values
 * under 4 characters (or under 4 once separators are removed) are never matched in text (ADR 0036,
 * section 4); their fields are masked whatever they show. Pure.
 */
export function secretMatcher(
  redaction: Pick<RedactionSet, 'redact' | 'fieldValues'>,
): (text: string) => boolean {
  const compactValues = [
    ...new Set(
      redaction.fieldValues
        .filter((v) => v.length >= MIN_REDACT_LENGTH)
        .map(compactText)
        .filter((v) => v.length >= MIN_REDACT_LENGTH),
    ),
  ];
  return (text) => {
    if (redactionHit(redaction, text)) return true;
    // Runs of whitespace, as the page lays text out over lines, read as one space. A single
    // quantifier over one character class: linear, no backtracking.
    const collapsed = text.replace(/\s+/g, ' ');
    if (collapsed !== text && redactionHit(redaction, collapsed)) return true;
    if (compactValues.length === 0) return false;
    const compact = compactText(text);
    return compactValues.some((v) => compact.includes(v));
  };
}

/** `secretMatcher(redaction)(text)`, for one text. Pure. */
export function showsSecret(
  redaction: Pick<RedactionSet, 'redact' | 'fieldValues'>,
  text: string,
): boolean {
  return secretMatcher(redaction)(text);
}

/**
 * Screenshot masking for one `scan` step of a flow that typed a value from a placeholder
 * (ADR 0036, section 4): fields masked, and elements whose text shows a value of `redaction`.
 */
export function flowScreenshotMasking(
  redaction: Pick<RedactionSet, 'redact' | 'fieldValues'>,
): ScreenshotMasking {
  return createScreenshotMasking({ matchesText: secretMatcher(redaction) });
}

/** The step's log line about its screenshots, or undefined when there is nothing to say. */
export function maskingSummary(masking: ScreenshotMasking): string | undefined {
  const { masked, failed, dropped } = masking.stats;
  const parts: string[] = [];
  if (masked) parts.push(`${masked} screenshot(s) taken with typed fields and shown values masked`);
  if (failed) parts.push(`${failed} not taken because the mask could not be computed`);
  if (dropped.length) {
    const names = [...new Set(dropped)].slice(0, 10).join(', ');
    parts.push(`${dropped.length} not stored because they were taken without the mask (${names})`);
  }
  return parts.length ? parts.join('; ') : undefined;
}
