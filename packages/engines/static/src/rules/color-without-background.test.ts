import {
  colorPairGap,
  colorWithoutBackgroundRule,
  type ColorAttributeInput,
} from './color-without-background.js';

const el = (o: Partial<ColorAttributeInput>): ColorAttributeInput => ({
  drawsBackgroundColor: false,
  drawsBackgroundImage: false,
  setsTextColor: false,
  hasText: true,
  ...o,
});

describe('static/color-without-background', () => {
  it('has rule metadata', () => {
    expect(colorWithoutBackgroundRule.id).toBe('static/color-without-background');
    expect(colorWithoutBackgroundRule.wcag).toEqual(['1.4.3', '1.4.8']);
    expect(colorWithoutBackgroundRule.tier).toBe('needs-review');
  });

  it('finds a <font color> with no background on the same element', () => {
    expect(colorPairGap(el({ htmlText: '#FFFFFF', setsTextColor: true }))).toBe(
      'text-without-background',
    );
  });

  it('finds a bgcolor with no text color of its own (F24 example: <body bgcolor> alone)', () => {
    expect(colorPairGap(el({ htmlBackground: 'white', drawsBackgroundColor: true }))).toBe(
      'background-without-text',
    );
  });

  it('finds a background image with no background color (<td background>)', () => {
    expect(
      colorPairGap(
        el({ htmlImage: './img/marker.gif', drawsBackgroundImage: true, setsTextColor: true }),
      ),
    ).toBe('image-without-background-color');
  });

  it('accepts a complete pair on the same element', () => {
    // <body text="#000000" bgcolor="#D7D7CD">
    expect(
      colorPairGap(
        el({
          htmlText: '#000000',
          htmlBackground: '#D7D7CD',
          drawsBackgroundColor: true,
          setsTextColor: true,
        }),
      ),
    ).toBeNull();
    // <td bgcolor="#EDEDED"> with td { color: #333 } in CSS.
    expect(
      colorPairGap(
        el({ htmlBackground: '#EDEDED', drawsBackgroundColor: true, setsTextColor: true }),
      ),
    ).toBeNull();
    // <font color> with a CSS background on the font element itself.
    expect(
      colorPairGap(el({ htmlText: 'navy', setsTextColor: true, drawsBackgroundColor: true })),
    ).toBeNull();
    // <td background bgcolor> with a text color.
    expect(
      colorPairGap(
        el({
          htmlImage: 'a.gif',
          htmlBackground: '#fff',
          drawsBackgroundImage: true,
          drawsBackgroundColor: true,
          setsTextColor: true,
        }),
      ),
    ).toBeNull();
  });

  it('leaves elements without visible text alone', () => {
    expect(
      colorPairGap(el({ htmlImage: 'border.gif', drawsBackgroundImage: true, hasText: false })),
    ).toBeNull();
  });

  it('never reads colors set only in CSS (body { color } on the default canvas)', () => {
    expect(colorPairGap(el({ setsTextColor: true }))).toBeNull();
    expect(colorPairGap(el({ drawsBackgroundColor: true }))).toBeNull();
    expect(colorPairGap(el({ drawsBackgroundImage: true }))).toBeNull();
  });
});
