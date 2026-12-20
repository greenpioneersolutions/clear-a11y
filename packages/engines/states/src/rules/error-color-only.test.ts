import {
  channelFamily,
  colorFamily,
  detectErrorColorOnly,
  errorColorChannels,
  errorColorOnlyRule,
  isErrorColor,
  namesField,
  parseColor,
  pickRenderedErrors,
  stateColorChannels,
  toLook,
  type ErrorColorOnlyInput,
  type RawLook,
  type RenderedField,
} from './error-color-only.js';

const GREY = 'rgb(94, 92, 100)';
const RED = 'rgb(179, 38, 30)';
const ORANGE = 'rgb(198, 70, 0)';
const GREEN = 'rgb(26, 127, 55)';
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
      ['rgb(230, 97, 0)', true], // orange
      ['rgb(198, 70, 0)', true], // dark orange
      ['rgb(245, 158, 11)', true], // amber (Tailwind v3 amber-500)
      ['rgb(217, 119, 6)', true], // amber-600
      ['rgb(255, 237, 213)', true], // pale orange warning background (orange-100)
      ['rgb(255, 247, 237)', false], // orange-50: too pale to tell from white
      ['rgb(255, 221, 0)', false], // GOV.UK focus yellow
      ['rgb(234, 179, 8)', false], // yellow-500
      ['rgb(210, 180, 140)', false], // tan
      ['rgb(120, 80, 40)', false], // brown
      ['rgb(245, 240, 230)', false], // warm off-white
      ['rgb(145, 65, 172)', false], // purple
      ['transparent', false],
      ['rgb(179 38 30 / 50%)', true],
      ['oklch(0.577 0.245 27.325)', true], // Tailwind v4 red-600
      ['oklch(57.7% 0.245 27.325)', true],
      ['oklch(0.936 0.032 17.717)', true], // Tailwind v4 red-100 background
      ['oklch(0.971 0.013 17.38)', false], // red-50: too pale to tell from white
      ['oklch(0.623 0.214 259.815)', false], // Tailwind v4 blue-500
      ['oklch(0.646 0.222 41.116)', true], // Tailwind v4 orange-600
      ['oklch(0.769 0.188 70.08)', true], // Tailwind v4 amber-500
      ['rgb(234, 88, 12)', true], // Tailwind v3 orange-600
      ['oklch(0.577 0.245 27.325 / 0.1)', false],
      ['color(srgb 0.8 0.1 0.1)', true],
      ['color(display-p3 0.8 0.1 0.1)', false], // not read: unknown colour space
    ])('%s is an error colour: %s', (color, expected) => {
      expect(isErrorColor(color)).toBe(expected);
    });

    it.each([
      ['rgb(179, 38, 30)', 'red'],
      ['rgb(212, 53, 28)', 'red'],
      ['rgb(230, 97, 0)', 'amber'],
      ['rgb(245, 158, 11)', 'amber'],
      ['rgb(26, 127, 55)', 'green'], // dark green
      ['rgb(38, 162, 105)', 'green'],
      ['rgb(0, 112, 60)', 'green'], // GOV.UK green
      ['rgb(220, 252, 231)', 'green'], // pale green success background (green-100)
      ['oklch(0.627 0.194 149.214)', 'green'], // Tailwind v4 green-600
      ['rgb(240, 253, 244)', undefined], // green-50: too pale
      ['rgb(140, 160, 140)', undefined], // sage grey
      ['rgb(13, 148, 136)', undefined], // teal
      ['rgb(26, 95, 180)', undefined], // blue
      ['rgb(94, 92, 100)', undefined], // grey
    ])('%s is in the colour family %s', (color, family) => {
      expect(colorFamily(color)).toBe(family);
    });

    it('reads percentages and alpha', () => {
      expect(parseColor('rgb(100% 0% 0% / 40%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.4 });
    });
  });

  describe('namesField', () => {
    it.each([
      ['Email address', 'Email is required', true],
      ['Passport number', 'Enter your passport number', true],
      ['Age', 'Enter your age', true],
      ['Passport number', 'You need to fix the errors on this page before continuing.', false],
      ['Your email', 'There is a problem with your answers', false], // "your" is a filler word
      ['Full name', 'Some answers need fixing before you can continue.', false],
      ['Postcode', 'Postcodes must be 5 digits', false], // whole words only
      ['', 'Email is required', false],
    ])('"%s" is named in "%s": %s', (name, text, expected) => {
      expect(namesField(name, text)).toBe(expected);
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

    it('finds an orange or amber error look', () => {
      const error = toLook(raw({ borderColor: ORANGE, backgroundColor: 'rgb(255, 237, 213)' }));
      expect(errorColorChannels(toLook(raw()), error)).toEqual(['border', 'background']);
    });

    it('ignores an orange brand colour the valid look already has', () => {
      const valid = toLook(raw({ borderColor: ORANGE }));
      expect(errorColorChannels(valid, toLook(raw({ borderColor: RED })))).toEqual([]);
    });

    it('is empty for a blue brand accent', () => {
      expect(
        errorColorChannels(toLook(raw()), toLook(raw({ borderColor: 'rgb(26, 95, 180)' }))),
      ).toEqual([]);
    });
  });

  describe('stateColorChannels and channelFamily', () => {
    it('finds the channels that turned green for success', () => {
      const after = toLook(raw({ borderColor: GREEN }));
      expect(stateColorChannels(toLook(raw()), after, 'success')).toEqual(['border']);
      expect(stateColorChannels(toLook(raw()), after, 'error')).toEqual([]);
    });

    it('names the family of the first changed channel', () => {
      const error = toLook(raw({ borderColor: ORANGE, backgroundColor: 'rgb(253, 236, 234)' }));
      expect(channelFamily(error, ['border', 'background'], 'error')).toBe('amber');
      expect(channelFamily(error, ['background'], 'error')).toBe('red');
    });
  });

  describe('detectErrorColorOnly', () => {
    it('reports a field that only turned red', () => {
      expect(detectErrorColorOnly(input())).toEqual({ channels: ['border'], family: 'red' });
    });

    it('reports a field that only turned orange or amber', () => {
      expect(detectErrorColorOnly(input({ error: toLook(raw({ borderColor: ORANGE })) }))).toEqual({
        channels: ['border'],
        family: 'amber',
      });
      expect(
        detectErrorColorOnly(input({ error: toLook(raw({ borderColor: 'rgb(245, 158, 11)' })) })),
      ).toEqual({ channels: ['border'], family: 'amber' });
    });

    it('does not treat a green "valid" look as an error', () => {
      expect(
        detectErrorColorOnly(input({ error: toLook(raw({ borderColor: GREEN })) })),
      ).toBeUndefined();
    });

    it('still reports when the field is aria-invalid but no message is linked', () => {
      expect(detectErrorColorOnly(input({ ariaInvalid: 'true' }))).toEqual({
        channels: ['border'],
        family: 'red',
      });
    });

    it('reports a ring that only changes colour (same spread)', () => {
      const valid = toLook(raw({ boxShadow: 'rgb(209, 213, 219) 0px 0px 0px 1px inset' }));
      const error = toLook(raw({ boxShadow: `${RED} 0px 0px 0px 1px inset` }));
      expect(detectErrorColorOnly(input({ valid, error }))).toEqual({
        channels: ['shadow'],
        family: 'red',
      });
    });

    it('treats a new outline as a shape change', () => {
      const error = toLook(raw({ outline: { color: RED, style: 'solid', width: '2px' } }));
      expect(detectErrorColorOnly(input({ error }))).toBeUndefined();
    });

    it('still reports when the border gets thinner (a lighter border is not a cue)', () => {
      const error = toLook(raw({ borderColor: RED, borderWidth: '1px' }));
      expect(detectErrorColorOnly(input({ error }))).toEqual({
        channels: ['border'],
        family: 'red',
      });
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
        'the orange was already there (a brand colour)',
        {
          valid: toLook(raw({ borderColor: ORANGE })),
          error: toLook(raw({ borderColor: ORANGE })),
        },
      ],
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

    it('picks fields shown in orange too', () => {
      const picked = pickRenderedErrors([
        field('#a', raw({ borderColor: ORANGE })),
        field('#b', raw()),
      ]);
      expect(picked.map((p) => [p.selector, p.reference])).toEqual([['#a', '#b']]);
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
