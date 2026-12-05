import { findingSummary, SUMMARY_WORDS } from './summary.js';

describe('findingSummary', () => {
  it('keeps the first sentence of a finding message', () => {
    expect(
      findingSummary(
        'This button has no accessible name. Screen reader users hear only "button" and cannot tell what it does.',
      ),
    ).toBe('This button has no accessible name.');
  });

  it('caps a long first sentence and marks the cut', () => {
    const long = Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ');
    const s = findingSummary(long);
    expect(s.endsWith('…')).toBe(true);
    expect(s.split(' ')).toHaveLength(SUMMARY_WORDS);
  });

  it('counts words the way a screen reader says them', () => {
    const axe =
      'Images must have alternative text: Element does not have an alt attribute aria-label attribute does not exist or is empty aria-labelledby attribute does not exist';
    const s = findingSummary(axe);
    expect(s.split(/[\s\p{P}\p{S}]+/u).filter(Boolean).length).toBeLessThanOrEqual(SUMMARY_WORDS);
    expect(s.startsWith('Images must have alternative text: Element does not have')).toBe(true);
  });

  it('does not split inside abbreviations or decimals without a following capital', () => {
    expect(findingSummary('Contrast is 3.2:1 here, below 4.5:1 for e.g. body text.')).toBe(
      'Contrast is 3.2:1 here, below 4.5:1 for e.g. body text.',
    );
  });

  it('returns short messages unchanged', () => {
    expect(findingSummary('  Missing  label ')).toBe('Missing label');
  });
});
