import {
  detectErrorColorOnly,
  errorColorChannels,
  errorColorOnlyRule,
  isErrorColor,
  pickRenderedErrors,
  toLook,
  type ErrorColorOnlyInput,
  type RawLook,
  type RenderedField,
} from './error-color-only.js';

const GREY = 'rgb(94, 92, 100)';
const RED = 'rgb(179, 38, 30)';
const WHITE = 'rgb(255, 255, 255)';
const INK = 'rgb(26, 26, 26)';

/** A computed-style look: 2px solid border in `border` colour, white background. */
function raw(
  over: Partial<RawLook> & { borderColor?: string; borderWidth?: string } = {},
): RawLook {
  const { borderColor = GREY, borderWidth = '2px', ...rest } = over;
  const side = { color: borderColor, style: 'solid', width: borderWidth };
  return {
    border: [side, side, side, side],
    outline: { color: INK, style: 'none', width: '0px' },
    backgroundColor: WHITE,
    color: INK,
    boxShadow: 'none',
    backgroundImage: 'none',
    ...rest,
  };
}

function input(over: Partial<ErrorColorOnlyInput> = {}): ErrorColorOnlyInput {
  return {
    valid: toLook(raw()),
    error: toLook(raw({ borderColor: RED })),
    focused: false,
    ariaInvalid: null,
    linkedMessage: false,
    nearbyText: false,
    icon: false,
    namedElsewhere: false,
    ...over,
  };
}

describe('states/error-color-only', () => {
  it('has rule metadata', () => {
    expect(errorColorOnlyRule.id).toBe('states/error-color-only');
    expect(errorColorOnlyRule.wcag).toEqual(['1.4.1', '3.3.1']);
    expect(errorColorOnlyRule.tier).toBe('likely');
  });

  describe('isErrorColor', () => {
    it.each([
      ['rgb(179, 38, 30)', true], // dark red
      ['rgb(212, 53, 28)', true], // orange-red (GOV.UK error colour)
      ['rgb(223, 48, 52)', true],
      ['rgb(220, 53, 69)', true], // pinkish red
      ['rgb(253, 236, 234)', true], // pale pink error background
      ['rgba(179, 38, 30, 0.1)', false], // nearly transparent
      ['rgba(0, 0, 0, 0)', false],
      ['rgb(94, 92, 100)', false], // grey
      ['rgb(255, 255, 255)', false],
      ['rgb(26, 95, 180)', false], // blue
      ['rgb(38, 162, 105)', false], // green
      ['rgb(230, 97, 0)', false], // orange
      ['rgb(145, 65, 172)', false], // purple
      ['transparent', false],
    ])('%s is an error colour: %s', (color, expected) => {
      expect(isErrorColor(color)).toBe(expected);
    });
  });

  describe('toLook', () => {
    it('ignores the colour of borders and outlines that are not drawn', () => {
      const look = toLook(
        raw({
          border: [
            { color: RED, style: 'none', width: '2px' },
            { color: RED, style: 'solid', width: '0px' },
            { color: GREY, style: 'solid', width: '1px' },
            { color: RED, style: 'hidden', width: '3px' },
          ],
          outline: { color: RED, style: 'none', width: '3px' },
        }),
      );
      expect(look.borderColors).toEqual([GREY]);
      expect(look.outlineColor).toBeNull();
      expect(look.edgeWidth).toBe(1);
    });

    it('reads shadow colours and spread', () => {
      const look = toLook(
        raw({ boxShadow: `${RED} 0px 0px 0px 2px inset, rgba(0, 0, 0, 0.2) 0px 1px 2px 0px` }),
      );
      expect(look.shadowColors).toEqual([RED, 'rgba(0, 0, 0, 0.2)']);
      expect(look.edgeWidth).toBe(4); // 2px border + 2px spread
    });
  });

  describe('errorColorChannels', () => {
    it('lists each channel that turned to an error colour', () => {
      const error = toLook(raw({ borderColor: RED, backgroundColor: 'rgb(253, 236, 234)' }));
      expect(errorColorChannels(toLook(raw()), error)).toEqual(['border', 'background']);
    });

    it('ignores channels that were already red in the valid look', () => {
      const valid = toLook(raw({ color: RED }));
      const error = toLook(raw({ color: RED, backgroundColor: 'rgb(253, 236, 234)' }));
      expect(errorColorChannels(valid, error)).toEqual(['background']);
    });

    it('finds outline, shadow and text colour', () => {
      const error = toLook(
        raw({
          outline: { color: RED, style: 'solid', width: '1px' },
          boxShadow: `${RED} 0px 0px 3px 0px`,
          color: RED,
        }),
      );
      expect(errorColorChannels(toLook(raw()), error)).toEqual(['outline', 'shadow', 'text']);
    });

    it('is empty when the new colour is not an error colour', () => {
      expect(
        errorColorChannels(toLook(raw()), toLook(raw({ borderColor: 'rgb(38, 162, 105)' }))),
      ).toEqual([]);
    });
  });

  describe('detectErrorColorOnly', () => {
    it('reports a field that only turned red', () => {
      expect(detectErrorColorOnly(input())).toEqual({ channels: ['border'] });
    });

    it('still reports when the field is aria-invalid but no message is linked', () => {
      expect(detectErrorColorOnly(input({ ariaInvalid: 'true' }))).toEqual({
        channels: ['border'],
      });
    });

    it('still reports when the border gets thinner (a lighter border is not a cue)', () => {
      const error = toLook(raw({ borderColor: RED, borderWidth: '1px' }));
      expect(detectErrorColorOnly(input({ error }))).toEqual({ channels: ['border'] });
    });

    it.each<[string, Partial<ErrorColorOnlyInput>]>([
      ['the field has focus', { focused: true }],
      ['text next to the field says what is wrong', { nearbyText: true }],
      ['an error summary names or links the field', { namedElsewhere: true }],
      ['an icon appeared', { icon: true }],
      [
        'aria-invalid comes with a linked visible message',
        { ariaInvalid: 'true', linkedMessage: true },
      ],
      ['nothing turned red', { error: toLook(raw()) }],
      [
        'the border also got thicker',
        { error: toLook(raw({ borderColor: RED, borderWidth: '3px' })) },
      ],
      [
        'a background image (an icon) appeared in the field',
        { error: toLook(raw({ borderColor: RED, backgroundImage: 'url("warning.svg")' })) },
      ],
    ])('does not report when %s', (_why, over) => {
      expect(detectErrorColorOnly(input(over))).toBeUndefined();
    });
  });

  describe('pickRenderedErrors', () => {
    const field = (
      selector: string,
      look: RawLook,
      over: Partial<RenderedField> = {},
    ): RenderedField => ({
      selector,
      group: 'form#permit|text',
      look,
      errorSign: true,
      nativeInvalid: false,
      focused: false,
      ...over,
    });

    it('compares red fields with the most common look among the others', () => {
      const picked = pickRenderedErrors([
        field('#a', raw({ borderColor: RED })),
        field('#b', raw()),
        field('#c', raw({ borderColor: RED })),
        field('#d', raw()),
        field('#e', raw({ backgroundColor: 'rgb(240, 240, 240)' })),
      ]);
      expect(picked.map((p) => [p.selector, p.reference])).toEqual([
        ['#a', '#b'],
        ['#c', '#b'],
      ]);
      expect(picked[0]?.valid).toEqual(toLook(raw()));
    });

    it('needs a field without the error colour in the same group', () => {
      expect(
        pickRenderedErrors([
          field('#a', raw({ borderColor: RED })),
          field('#b', raw(), { group: 'form#other|text' }),
        ]),
      ).toEqual([]);
    });

    it('needs a sign that the page shows errors', () => {
      expect(
        pickRenderedErrors([
          field('#a', raw({ borderColor: RED }), { errorSign: false }),
          field('#b', raw()),
        ]),
      ).toEqual([]);
    });

    it('skips fields the browser validates itself, and focused fields', () => {
      expect(
        pickRenderedErrors([
          field('#a', raw({ borderColor: RED }), { nativeInvalid: true }),
          field('#b', raw({ borderColor: RED }), { focused: true }),
          field('#c', raw()),
        ]),
      ).toEqual([]);
    });
  });
});
