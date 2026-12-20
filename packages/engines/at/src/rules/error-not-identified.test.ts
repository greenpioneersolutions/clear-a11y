import {
  detectErrorNotIdentified,
  errorNotIdentifiedRule,
  isGreen,
  turnedGreenOnly,
} from './error-not-identified.js';

const field = {
  selector: '#email',
  invalidBefore: false,
  invalidAfter: false,
  styleChanged: false,
};

describe('at/error-not-identified', () => {
  it('has rule metadata', () => {
    expect(errorNotIdentifiedRule.id).toBe('at/error-not-identified');
    expect(errorNotIdentifiedRule.wcag).toEqual(['3.3.1']);
    expect(errorNotIdentifiedRule.tier).toBe('violation');
  });

  it('detects fields marked invalid only visually or only with aria-invalid', () => {
    expect(
      detectErrorNotIdentified({ fields: [{ ...field, styleChanged: true }], newText: false }),
    ).toHaveLength(1);
    expect(
      detectErrorNotIdentified({ fields: [{ ...field, invalidAfter: true }], newText: false }),
    ).toHaveLength(1);
  });

  it('does not flag the correct pattern (an error text appeared)', () => {
    expect(
      detectErrorNotIdentified({ fields: [{ ...field, styleChanged: true }], newText: true }),
    ).toEqual([]);
    expect(
      detectErrorNotIdentified({
        fields: [{ ...field, invalidAfter: true }],
        newText: false,
        describedChange: true,
      }),
    ).toEqual([]);
  });

  it('ignores fields that did not change', () => {
    expect(
      detectErrorNotIdentified({
        fields: [field, { ...field, invalidBefore: true, invalidAfter: true }],
        newText: false,
      }),
    ).toEqual([]);
  });

  it('does not flag a field that only turned green (an accepted answer, not an error)', () => {
    expect(
      detectErrorNotIdentified({
        fields: [{ ...field, styleChanged: true, turnedGreen: true }],
        newText: false,
      }),
    ).toEqual([]);
    // aria-invalid still counts, whatever the colour.
    expect(
      detectErrorNotIdentified({
        fields: [{ ...field, styleChanged: true, turnedGreen: true, invalidAfter: true }],
        newText: false,
      }),
    ).toHaveLength(1);
  });

  describe('turnedGreenOnly', () => {
    const grey = 'rgb(94, 92, 100)|rgb(94, 92, 100)|2px|rgb(255, 255, 255)|none';

    it('is true when the border turns green', () => {
      const green = 'rgb(26, 127, 55)|rgb(26, 127, 55)|2px|rgb(255, 255, 255)|none';
      expect(turnedGreenOnly(grey, green)).toBe(true);
    });

    it('is true for a pale green background and a green shadow', () => {
      const after =
        'rgb(94, 92, 100)|rgb(94, 92, 100)|2px|rgb(220, 245, 225)|rgb(26, 127, 55) 0px 0px 0px 2px';
      expect(turnedGreenOnly(grey, after)).toBe(true);
    });

    it('is false for a red or orange border', () => {
      expect(
        turnedGreenOnly(grey, 'rgb(179, 38, 30)|rgb(179, 38, 30)|2px|rgb(255, 255, 255)|none'),
      ).toBe(false);
      expect(
        turnedGreenOnly(grey, 'rgb(230, 120, 0)|rgb(230, 120, 0)|2px|rgb(255, 255, 255)|none'),
      ).toBe(false);
    });

    it('is false when the border also got thicker, or only part of the change is green', () => {
      expect(
        turnedGreenOnly(grey, 'rgb(26, 127, 55)|rgb(26, 127, 55)|4px|rgb(255, 255, 255)|none'),
      ).toBe(false);
      expect(
        turnedGreenOnly(grey, 'rgb(26, 127, 55)|rgb(26, 127, 55)|2px|rgb(255, 230, 230)|none'),
      ).toBe(false);
    });

    it('is false when nothing changed or the shadow was removed', () => {
      expect(turnedGreenOnly(grey, grey)).toBe(false);
      const shadow =
        'rgb(94, 92, 100)|rgb(94, 92, 100)|2px|rgb(255, 255, 255)|rgb(26, 127, 55) 0px 0px 0px 2px';
      expect(turnedGreenOnly(shadow, grey)).toBe(false);
    });
  });

  describe('isGreen', () => {
    it('accepts success greens and rejects teal, sage grey, transparent and other formats', () => {
      expect(isGreen('rgb(26, 127, 55)')).toBe(true);
      expect(isGreen('rgba(0, 128, 0, 1)')).toBe(true);
      expect(isGreen('rgb(0, 128, 128)')).toBe(false); // teal
      expect(isGreen('rgb(140, 150, 140)')).toBe(false); // sage grey
      expect(isGreen('rgba(0, 128, 0, 0.1)')).toBe(false);
      expect(isGreen('oklch(0.5 0.1 140)')).toBe(false);
    });
  });
});
