import {
  closingParen,
  MAX_SHADOW_SELECTOR_LENGTH,
  parseShadowHoverSelector,
  shadowHoverTargets,
} from './shadow-hover.js';

describe('closingParen', () => {
  it('finds the matching parenthesis past nested ones, brackets and quotes', () => {
    const text = ':host(:is(.a, [data-x=")"]):hover) .tip';
    expect(text.charAt(closingParen(text, 5))).toBe(')');
    expect(text.slice(closingParen(text, 5) + 1)).toBe(' .tip');
  });

  it('returns -1 when the parenthesis is not closed or not there', () => {
    expect(closingParen(':host(:hover .tip', 5)).toBe(-1);
    expect(closingParen(':host .tip', 5)).toBe(-1);
  });
});

describe('parseShadowHoverSelector', () => {
  it('makes the host the trigger for :host(:hover) and :host(:focus-within) rules', () => {
    expect(parseShadowHoverSelector(':host(:hover) .tip')).toEqual({
      host: true,
      trigger: '',
      revealed: '.tip',
    });
    expect(parseShadowHoverSelector(':host(:focus-within) > [role="tooltip"]')).toEqual({
      host: true,
      trigger: '',
      revealed: '> [role="tooltip"]',
    });
    expect(parseShadowHoverSelector(':host(.open:hover:not(.dismissed)) .tip')).toMatchObject({
      host: true,
      revealed: '.tip',
    });
  });

  it('ignores :host rules that only restyle the host', () => {
    expect(parseShadowHoverSelector(':host(:hover)')).toBeUndefined();
    expect(parseShadowHoverSelector(':host(:hover)::after')).toBeUndefined();
    expect(parseShadowHoverSelector(':host(:hover) >')).toBeUndefined();
  });

  it('splits rules on elements inside the root like document rules', () => {
    expect(parseShadowHoverSelector('.help:hover + .tip')).toEqual({
      host: false,
      trigger: '.help',
      revealed: '+ .tip',
    });
    expect(parseShadowHoverSelector(':host .help:focus-visible ~ .tip')).toEqual({
      host: false,
      trigger: '.help',
      revealed: '~ .tip',
    });
    expect(parseShadowHoverSelector(':host(.compact) > .wrap:hover .tip')).toEqual({
      host: false,
      trigger: '.wrap',
      revealed: '.tip',
    });
  });

  it('skips rules that restyle their own trigger, other events and :host-context', () => {
    expect(parseShadowHoverSelector('button:hover')).toBeUndefined();
    expect(parseShadowHoverSelector(':host(:active) .tip')).toBeUndefined();
    expect(parseShadowHoverSelector(':host-context(.dark) .help:hover .tip')).toBeUndefined();
    expect(parseShadowHoverSelector(':host(:hover) .tip', [])).toBeUndefined();
  });

  it('follows the events asked for', () => {
    expect(parseShadowHoverSelector(':host(:focus-within) .tip', ['hover'])).toBeUndefined();
    expect(parseShadowHoverSelector(':host(:focus-within) .tip', ['focus'])).toMatchObject({
      host: true,
    });
  });

  it('skips selectors longer than the cap', () => {
    const long = `:host(:hover) ${'.a '.repeat(MAX_SHADOW_SELECTOR_LENGTH)}`;
    expect(parseShadowHoverSelector(long)).toBeUndefined();
  });

  it('stays fast on long adversarial input', () => {
    const inputs = [
      `:host(${'('.repeat(MAX_SHADOW_SELECTOR_LENGTH - 10)}`,
      `:host(${'"\\'.repeat(400)}`,
      `${':host '.repeat(150)}.a:hover .b`,
      `:host(${':hover'.repeat(150)}) ${' '.repeat(50)}`,
      `.x${':focus'.repeat(150)}`,
    ];
    for (const input of inputs) {
      expect(input.length).toBeLessThanOrEqual(MAX_SHADOW_SELECTOR_LENGTH);
      // Finishes (the test timeout catches a hang) and never throws.
      expect(() => parseShadowHoverSelector(input)).not.toThrow();
    }
    const many = Array.from({ length: 2_000 }, () => `:host(${'['.repeat(200)}`);
    expect(shadowHoverTargets(many)).toEqual([]);
  });
});

describe('shadowHoverTargets', () => {
  it('splits selector lists and drops duplicates', () => {
    expect(
      shadowHoverTargets([
        ':host(:hover) .tip, :host(:focus-within) .tip',
        ':host(:hover) .tip',
        '.help:hover + .tip',
        'button:hover',
      ]),
    ).toEqual([
      { host: true, trigger: '', revealed: '.tip' },
      { host: false, trigger: '.help', revealed: '+ .tip' },
    ]);
  });

  it('skips a selector list longer than four times the cap', () => {
    const list = Array.from({ length: 1_200 }, (_, i) => `:host(:hover) .t${i}`).join(', ');
    expect(list.length).toBeGreaterThan(MAX_SHADOW_SELECTOR_LENGTH * 4);
    expect(shadowHoverTargets([list])).toEqual([]);
  });
});
