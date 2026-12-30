import { createScreenshotMasking, type ScreenshotMasking } from '@clear-a11y/browser';
import type { RedactionSet } from '@clear-a11y/core';

/**
 * Longest page text matched in one piece. Longer texts (a whole page's text, joined) are matched
 * in overlapping windows, so a value anywhere in them is still found without one very long scan.
 */
export const SECRET_TEXT_WINDOW = 20_000;

/**
 * True when `text` shows a value of the redaction set, in any form the set redacts (ignoring case,
 * URL- and HTML-encoded, a cut-off start before an ellipsis), also when the page breaks the value
 * across lines or runs of spaces. Values under 4 characters are never matched in text (ADR 0036,
 * section 4); their fields are masked whatever they show. Pure.
 */
export function showsSecret(redaction: Pick<RedactionSet, 'redact'>, text: string): boolean {
  const hit = (t: string) => redaction.redact(t) !== t;
  // Runs of whitespace, as the page lays text out over lines, read as one space. A single
  // quantifier over one character class: linear, no backtracking.
  const collapsed = text.replace(/\s+/g, ' ');
  for (const t of collapsed === text ? [text] : [text, collapsed]) {
    if (t.length <= SECRET_TEXT_WINDOW) {
      if (hit(t)) return true;
      continue;
    }
    // Windows overlap by half, and no value form is longer than half a window, so every match
    // lies whole inside one window. A value longer than that is still matched in its fields.
    const step = SECRET_TEXT_WINDOW / 2;
    for (let start = 0; start < t.length; start += step) {
      if (hit(t.slice(start, start + SECRET_TEXT_WINDOW))) return true;
      if (start + SECRET_TEXT_WINDOW >= t.length) break;
    }
  }
  return false;
}

/**
 * Screenshot masking for one `scan` step of a flow that typed a value from a placeholder
 * (ADR 0036, section 4): fields masked, and elements whose text shows a value of `redaction`.
 */
export function flowScreenshotMasking(redaction: Pick<RedactionSet, 'redact'>): ScreenshotMasking {
  return createScreenshotMasking({ matchesText: (text) => showsSecret(redaction, text) });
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
