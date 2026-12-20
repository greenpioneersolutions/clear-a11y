import { toLook, type RawLook } from './error-color-only.js';
import {
  detectErrorNotInText,
  errorNotInTextRule,
  turnedGreen,
  type ErrorNotInTextInput,
} from './error-not-in-text.js';

/** A computed-style look: 2px solid border in `color`, white background. */
function look(color: string, backgroundColor = 'rgb(255, 255, 255)'): ReturnType<typeof toLook> {
  const side = { color, style: 'solid', width: '2px' };
  const raw: RawLook = {
    border: [side, side, side, side],
    outline: { color: 'rgb(26, 26, 26)', style: 'none', width: '0px' },
    backgroundColor,
    color: 'rgb(26, 26, 26)',
    boxShadow: 'none',
    backgroundImage: 'none',
  };
  return toLook(raw);
}

const base: ErrorNotInTextInput = {
  newTextOnPage: 0,
  styleChanged: false,
  focused: false,
  ariaInvalidBefore: null,
  ariaInvalid: null,
  nativeInvalid: false,
};

describe('states/error-not-in-text', () => {
  it('has rule metadata', () => {
    expect(errorNotInTextRule.id).toBe('states/error-not-in-text');
    expect(errorNotInTextRule.wcag).toEqual(['3.3.1', '1.4.1']);
    expect(errorNotInTextRule.tier).toBe('likely');
  });

  it('detects a field that only turns red', () => {
    expect(detectErrorNotInText({ ...base, styleChanged: true })).toBe(true);
  });

  it('detects a field that becomes aria-invalid with no message anywhere', () => {
    expect(detectErrorNotInText({ ...base, ariaInvalid: 'true' })).toBe(true);
  });

  it('does not flag the correct pattern (a text message appeared)', () => {
    expect(
      detectErrorNotInText({ ...base, styleChanged: true, ariaInvalid: 'true', newTextOnPage: 2 }),
    ).toBe(false);
  });

  it('ignores focused fields, unchanged fields and native validation bubbles', () => {
    expect(detectErrorNotInText({ ...base, styleChanged: true, focused: true })).toBe(false);
    expect(detectErrorNotInText(base)).toBe(false);
    expect(detectErrorNotInText({ ...base, styleChanged: true, nativeInvalid: true })).toBe(false);
    expect(detectErrorNotInText({ ...base, ariaInvalidBefore: 'true', ariaInvalid: 'true' })).toBe(
      false,
    );
  });

  it('does not flag a field that only turned green (an accepted answer, not an error)', () => {
    expect(detectErrorNotInText({ ...base, styleChanged: true, turnedGreen: true })).toBe(false);
    // aria-invalid still counts, whatever the colour.
    expect(
      detectErrorNotInText({ ...base, styleChanged: true, turnedGreen: true, ariaInvalid: 'true' }),
    ).toBe(true);
  });

  it('turnedGreen: true for a green border, false for red, unchanged or mixed', () => {
    const grey = look('rgb(94, 92, 100)');
    expect(turnedGreen(grey, look('rgb(26, 127, 55)'))).toBe(true);
    expect(turnedGreen(grey, look('rgb(179, 38, 30)'))).toBe(false);
    expect(turnedGreen(grey, grey)).toBe(false);
    expect(turnedGreen(grey, look('rgb(26, 127, 55)', 'rgb(255, 225, 225)'))).toBe(false);
  });
});
