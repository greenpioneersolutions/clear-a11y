import {
  comparable,
  describeErrorMessageHidden,
  detectErrorMessageHidden,
  errorMessageHiddenRule,
  exposedIn,
  type HiddenTextBox,
} from './error-message-hidden.js';

// ACT 36b590 Failed Example 4: the message is shown, but aria-hidden="true" hides it.
const actText = 'Invalid value for age. Age must be at least 1.';
const box = (over: Partial<HiddenTextBox> = {}): HiddenTextBox => ({
  selector: '#error',
  text: actText,
  errorBox: true,
  referenced: false,
  exposedElsewhere: false,
  ...over,
});

describe('states/error-message-hidden', () => {
  it('has rule metadata', () => {
    expect(errorMessageHiddenRule.id).toBe('states/error-message-hidden');
    expect(errorMessageHiddenRule.wcag).toEqual(['3.3.1']);
    expect(errorMessageHiddenRule.tier).toBe('likely');
  });

  describe('detectErrorMessageHidden', () => {
    it('reports ACT 36b590 Failed Example 4', () => {
      expect(detectErrorMessageHidden(box())).toBe(true);
    });

    it('stays quiet when a field points at the message (aria-describedby reads hidden text)', () => {
      expect(detectErrorMessageHidden(box({ referenced: true }))).toBe(false);
    });

    it('stays quiet when the same text is exposed elsewhere (a visually hidden copy)', () => {
      expect(detectErrorMessageHidden(box({ exposedElsewhere: true }))).toBe(false);
    });

    it('stays quiet on a hidden box not marked as an error box', () => {
      expect(detectErrorMessageHidden(box({ errorBox: false }))).toBe(false);
    });

    it.each(['*', 'Required', 'On Off', 'Ask for Sam at the counter.'])(
      'stays quiet on hidden text that does not read as an error: %j',
      (text) => {
        expect(detectErrorMessageHidden(box({ text }))).toBe(false);
      },
    );

    it('stays quiet on a long block of hidden text', () => {
      expect(detectErrorMessageHidden(box({ text: `Error ${'word '.repeat(200)}` }))).toBe(false);
    });
  });

  describe('exposedIn', () => {
    const page = comparable(
      'Renew a permit. Error: Invalid value for age. Age must be at least 1. Send',
    );

    it('finds the hidden text in the exposed text, ignoring case and punctuation', () => {
      expect(exposedIn('invalid value for age, age must be at least 1', page)).toBe(true);
    });

    it('matches whole words only', () => {
      expect(exposedIn('alid value', page)).toBe(false);
    });

    it('does not count text missing from the exposed text', () => {
      expect(exposedIn('Enter your postcode', page)).toBe(false);
    });

    it('does not count empty text', () => {
      expect(exposedIn(' * ', page)).toBe(false);
    });

    it('handles a long adversarial string', () => {
      const long = `${'-'.repeat(100_000)}${' a'.repeat(100_000)}`;
      expect(exposedIn(long, page)).toBe(false);
      expect(comparable(long).length).toBeLessThanOrEqual(1202);
    });
  });

  it('quotes the message in the finding', () => {
    expect(describeErrorMessageHidden(actText)).toContain(`"${actText}"`);
    expect(describeErrorMessageHidden(actText)).toContain('aria-hidden="true"');
  });
});
