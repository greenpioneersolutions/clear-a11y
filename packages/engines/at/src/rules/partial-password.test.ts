import { classifyCharGroup, partialPasswordRule, type CharGroupInput } from './partial-password.js';

const group = (over: Partial<CharGroupInput>): CharGroupInput => ({
  count: 3,
  passwordTypes: 0,
  numericTypes: 0,
  oneTimeCode: false,
  text: '',
  ...over,
});

describe('at/partial-password', () => {
  it('has rule metadata', () => {
    expect(partialPasswordRule.id).toBe('at/partial-password');
    expect(partialPasswordRule.wcag).toEqual(['3.3.8']);
    expect(partialPasswordRule.tier).toBe('likely');
  });

  it('detects characters of a password asked for one at a time', () => {
    expect(
      classifyCharGroup(
        group({ passwordTypes: 3, text: 'Enter characters 2, 5 and 8 of your password' }),
      ),
    ).toBe('partial-password');
    // Text boxes, but the words say which characters of the memorable word.
    expect(
      classifyCharGroup(group({ text: 'Memorable word: 1st letter 4th letter 6th letter' })),
    ).toBe('partial-password');
    // Masked boxes with no words at all.
    expect(classifyCharGroup(group({ passwordTypes: 3 }))).toBe('partial-password');
  });

  it('tells a split one-time code from a partial password', () => {
    expect(classifyCharGroup(group({ count: 6, text: 'Enter the 6-digit code we sent' }))).toBe(
      'split-code',
    );
    expect(classifyCharGroup(group({ count: 4, numericTypes: 4, text: 'Digit 1 Digit 2' }))).toBe(
      'split-code',
    );
    expect(classifyCharGroup(group({ count: 6, oneTimeCode: true, passwordTypes: 6 }))).toBe(
      'split-code',
    );
    // Masked code boxes named as a code are a code, not a password.
    expect(
      classifyCharGroup(group({ count: 6, passwordTypes: 6, text: 'Verification code' })),
    ).toBe('split-code');
  });

  it('does not flag other groups of one-character fields', () => {
    expect(classifyCharGroup(group({ count: 1, passwordTypes: 1 }))).toBeNull();
    expect(classifyCharGroup(group({ count: 2, text: 'Your initials' }))).toBeNull();
    expect(classifyCharGroup(group({ count: 30, numericTypes: 30, text: 'Sudoku' }))).toBeNull();
  });

  it('reads long adversarial text in bounded time', () => {
    const text = `${'character '.repeat(5000)}x`;
    expect(classifyCharGroup(group({ text }))).toBeNull();
  });
});
