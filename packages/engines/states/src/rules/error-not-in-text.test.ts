import { toLook, type RawLook } from './error-color-only.js';
import {
  detectErrorNotInText,
  errorNotInTextRule,
  isGreenTint,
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

  it('turnedGreen: true for a pale green tint alone (Tailwind green-50, #200)', () => {
    const grey = look('rgb(94, 92, 100)');
    // A saved field takes only a pale green background: a success look, not an error.
    const tinted = look('rgb(94, 92, 100)', 'rgb(240, 253, 244)');
    expect(turnedGreen(grey, tinted)).toBe(true);
    expect(
      detectErrorNotInText({
        ...base,
        styleChanged: true,
        turnedGreen: turnedGreen(grey, tinted),
      }),
    ).toBe(false);
  });

  it('turnedGreen: true when a light green border turns a darker green', () => {
    expect(turnedGreen(look('rgb(120, 200, 140)'), look('rgb(26, 127, 55)'))).toBe(true);
    // The same green before and after is no change.
    expect(turnedGreen(look('rgb(26, 127, 55)'), look('rgb(26, 127, 55)'))).toBe(false);
  });

  it('turnedGreen: false when a red or pink appears with the tint, or the change is not green', () => {
    const grey = look('rgb(94, 92, 100)');
    expect(turnedGreen(grey, look('rgb(179, 38, 30)', 'rgb(240, 253, 244)'))).toBe(false);
    expect(turnedGreen(grey, look('rgb(94, 92, 100)', 'rgb(255, 240, 240)'))).toBe(false);
    expect(turnedGreen(grey, look('rgb(30, 90, 200)'))).toBe(false);
    expect(turnedGreen(grey, look('rgb(94, 92, 100)', 'rgb(248, 248, 248)'))).toBe(false);
  });

  it('isGreenTint: greens and pale green tints, not greys, teals or blues', () => {
    expect(isGreenTint('rgb(26, 127, 55)')).toBe(true);
    expect(isGreenTint('rgb(240, 253, 244)')).toBe(true);
    expect(isGreenTint('rgb(230, 244, 234)')).toBe(true);
    expect(isGreenTint('rgb(250, 250, 250)')).toBe(false);
    expect(isGreenTint('rgb(250, 254, 251)')).toBe(false);
    expect(isGreenTint('rgb(0, 128, 128)')).toBe(false);
    expect(isGreenTint('rgb(30, 90, 200)')).toBe(false);
    expect(isGreenTint('rgba(26, 127, 55, 0.1)')).toBe(false);
    expect(isGreenTint('transparent')).toBe(false);
  });
});
