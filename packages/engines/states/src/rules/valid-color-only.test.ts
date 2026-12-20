import { toLook, type ErrorColorOnlyInput, type RawLook } from './error-color-only.js';
import { detectValidColorOnly, validColorOnlyRule } from './valid-color-only.js';

const GREY = 'rgb(94, 92, 100)';
const GREEN = 'rgb(26, 127, 55)';
const RED = 'rgb(179, 38, 30)';
const WHITE = 'rgb(255, 255, 255)';
const INK = 'rgb(26, 26, 26)';

/** A computed-style look: 2px solid border in `borderColor`, white background. */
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
    error: toLook(raw({ borderColor: GREEN })),
    focused: false,
    ariaInvalid: null,
    linkedMessage: false,
    nearbyText: false,
    icon: false,
    namedElsewhere: false,
    ...over,
  };
}

describe('states/valid-color-only', () => {
  it('has rule metadata', () => {
    expect(validColorOnlyRule.id).toBe('states/valid-color-only');
    expect(validColorOnlyRule.wcag).toEqual(['1.4.1']);
    expect(validColorOnlyRule.tier).toBe('needs-review');
  });

  it('reports a field that only turned green', () => {
    expect(detectValidColorOnly(input())).toEqual({ channels: ['border'], family: 'green' });
  });

  it('reports a pale green background', () => {
    const error = toLook(raw({ backgroundColor: 'rgb(220, 252, 231)' }));
    expect(detectValidColorOnly(input({ error }))).toEqual({
      channels: ['background'],
      family: 'green',
    });
  });

  it('reads oklch greens (Tailwind v4 green-600)', () => {
    const error = toLook(raw({ borderColor: 'oklch(0.627 0.194 149.214)' }));
    expect(detectValidColorOnly(input({ error }))?.channels).toEqual(['border']);
  });

  it.each<[string, Partial<ErrorColorOnlyInput>]>([
    ['the field has focus', { focused: true }],
    ['text next to the field says it is fine', { nearbyText: true }],
    ['text elsewhere names the field', { namedElsewhere: true }],
    ['an icon appeared', { icon: true }],
    ['the field is aria-invalid', { ariaInvalid: 'true' }],
    ['nothing turned green', { error: toLook(raw()) }],
    ['it turned red, not green', { error: toLook(raw({ borderColor: RED })) }],
    ['it also took an error colour', { error: toLook(raw({ borderColor: GREEN, color: RED })) }],
    ['it was already green (a brand colour)', { valid: toLook(raw({ borderColor: GREEN })) }],
    [
      'the border also got thicker',
      { error: toLook(raw({ borderColor: GREEN, borderWidth: '3px' })) },
    ],
    [
      'a tick drawn as a background image appeared',
      { error: toLook(raw({ borderColor: GREEN, backgroundImage: 'url("check.svg")' })) },
    ],
    [
      'it turned teal, a brand colour',
      { error: toLook(raw({ borderColor: 'rgb(13, 148, 136)' })) },
    ],
  ])('does not report when %s', (_why, over) => {
    expect(detectValidColorOnly(input(over))).toBeUndefined();
  });
});
