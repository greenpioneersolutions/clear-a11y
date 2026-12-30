import { createRedactionSet } from '@clear-a11y/core';
import {
  compactText,
  flowScreenshotMasking,
  maskingSummary,
  SECRET_TEXT_WINDOW,
  secretMatcher,
  showsSecret,
} from './flow-screenshots.js';

// Made-up values (ADR 0036, section 5).
const EMAIL = 'reader@example.test';
const PASSPHRASE = 'correct horse battery staple';
const redaction = createRedactionSet([
  { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: EMAIL },
  { placeholder: '${secret:pass}', value: PASSPHRASE },
  { placeholder: '${secret:pin}', value: '42' },
  { placeholder: '${secret:card}', value: '4242424242424242' },
  { placeholder: '${secret:phone}', value: '02079460000' },
]);

describe('showsSecret', () => {
  it('finds a value shown in page text, ignoring case', () => {
    expect(showsSecret(redaction, `Signed in as ${EMAIL}`)).toBe(true);
    expect(showsSecret(redaction, `SIGNED IN AS ${EMAIL.toUpperCase()}`)).toBe(true);
  });

  it('finds the URL-encoded form of a value', () => {
    expect(showsSecret(redaction, 'Profile: reader%40example.test')).toBe(true);
  });

  it('finds a value the page breaks over lines or runs of spaces', () => {
    expect(showsSecret(redaction, 'Phrase: correct horse\n      battery   staple')).toBe(true);
  });

  it('finds a value cut short before an ellipsis', () => {
    expect(showsSecret(redaction, 'Signed in as reader@exa…')).toBe(true);
  });

  it('finds a value the page shows reformatted: grouped, bracketed or split over lines', () => {
    expect(showsSecret(redaction, 'Card: 4242 4242 4242 4242')).toBe(true);
    expect(showsSecret(redaction, 'Card: 4242-4242-4242-4242')).toBe(true);
    expect(showsSecret(redaction, 'Phone: (020) 7946-0000')).toBe(true);
    expect(showsSecret(redaction, 'Phone: 020/7946.0000')).toBe(true);
    // A flex row that puts each part of the address in its own box.
    expect(showsSecret(redaction, 'reader\n@example.test')).toBe(true);
    expect(showsSecret(redaction, 'READER @ EXAMPLE . TEST')).toBe(true);
    // Invisible characters a page puts inside a value to let it wrap.
    expect(showsSecret(redaction, 'reader@\u200Bexample.test')).toBe(true);
    expect(showsSecret(redaction, 're\u00ADader@exam\u2060ple\u200C.te\u200Dst\uFEFF')).toBe(true);
  });

  it('does not match a value whose text is under 4 characters once separators are removed', () => {
    const short = createRedactionSet([{ placeholder: '${secret:x}', value: '1-2-3' }]);
    expect(secretMatcher(short)('Step 123 of 4')).toBe(false);
  });

  it('compacts text by removing whitespace and separators, ignoring case', () => {
    expect(compactText(' (020) 7946-0000 / A.B ')).toBe('02079460000ab');
    expect(compactText('a\u00ADb\u200Bc\u200Cd\u200De\u2060f\uFEFFg')).toBe('abcdefg');
  });

  it('does not match ordinary text, or values too short to match in text', () => {
    expect(showsSecret(redaction, 'Your basket: 42 items')).toBe(false);
    expect(showsSecret(redaction, 'Card ending 4242')).toBe(false);
    expect(showsSecret(redaction, 'reader at example dot test')).toBe(false);
    expect(showsSecret(redaction, '')).toBe(false);
  });

  it('finds a value anywhere in a text longer than one window, also across a window edge', () => {
    const filler = 'a'.repeat(SECRET_TEXT_WINDOW * 3);
    expect(showsSecret(redaction, `${filler} ${EMAIL}`)).toBe(true);
    for (const at of [
      SECRET_TEXT_WINDOW / 2 - 5,
      SECRET_TEXT_WINDOW - 5,
      SECRET_TEXT_WINDOW * 2 - 3,
    ]) {
      const text = `${'b'.repeat(at)}${EMAIL}${'b'.repeat(SECRET_TEXT_WINDOW)}`;
      expect(showsSecret(redaction, text), String(at)).toBe(true);
    }
    expect(showsSecret(redaction, filler)).toBe(false);
  });

  it('stays fast on long adversarial text', () => {
    // Whitespace runs, near-misses of the value and entity-like text, half a million characters.
    const text = `${' \n\t'.repeat(60_000)}${'reader@example.tes '.repeat(10_000)}${'&#'.repeat(50_000)}${'4242 '.repeat(3)}`;
    expect(showsSecret(redaction, text)).toBe(false);
  });
});

describe('maskingSummary', () => {
  it('says nothing when the step took no screenshots', () => {
    expect(maskingSummary(flowScreenshotMasking(redaction))).toBeUndefined();
  });

  it('counts masked, failed and dropped screenshots, naming the dropped ones', () => {
    const masking = flowScreenshotMasking(redaction);
    masking.stats.masked = 2;
    masking.stats.failed = 1;
    masking.stats.dropped.push('keyboard-focus-visible', 'keyboard-focus-visible');
    const line = maskingSummary(masking) ?? '';
    expect(line).toContain('2 screenshot(s) taken with typed fields and shown values masked');
    expect(line).toContain('1 not taken because the mask could not be computed');
    expect(line).toContain('2 not stored because they were taken without the mask');
    expect(line).toContain('(keyboard-focus-visible)');
    expect(line).not.toContain(EMAIL);
  });
});
