import {
  detectTextSpacingInlineImportant,
  SPACING_MINIMUMS,
  textSpacingInlineImportantRule,
  type InlineSpacingMeasure,
} from './text-spacing-inline-important.js';

const m = (over: Partial<InlineSpacingMeasure>): InlineSpacingMeasure => ({
  id: 1,
  selector: '#note',
  property: 'letter-spacing',
  declared: '0.1em',
  fontSize: 16,
  used: 1.6,
  lines: 3,
  ...over,
});

describe('visual/text-spacing-inline-important', () => {
  it('has rule metadata', () => {
    expect(textSpacingInlineImportantRule.id).toBe('visual/text-spacing-inline-important');
    expect(textSpacingInlineImportantRule.wcag).toEqual(['1.4.12']);
    // A user style sheet can still override it, and the page may offer its own control: likely.
    expect(textSpacingInlineImportantRule.tier).toBe('likely');
    expect(SPACING_MINIMUMS).toEqual({
      'letter-spacing': 0.12,
      'word-spacing': 0.16,
      'line-height': 1.5,
    });
  });

  it('finds letter spacing below 0.12em (ACT 24afc2 Failed Examples 1 to 4)', () => {
    // 0.1em of 16px; 2px of 20px; normal and initial (0).
    for (const [used, fontSize] of [
      [1.6, 16],
      [2, 20],
      [0, 16],
    ] as const) {
      const [r] = detectTextSpacingInlineImportant([m({ used, fontSize })]);
      expect(r?.failures[0]).toMatchObject({ property: 'letter-spacing', used });
      expect(r?.failures[0]?.required).toBeCloseTo(0.12 * fontSize);
    }
  });

  it('accepts letter spacing at or above 0.12em (ACT 24afc2 Passed Examples)', () => {
    // 0.15em of 16px; 3px of 25px; exactly 0.12em.
    expect(
      detectTextSpacingInlineImportant([
        m({ used: 2.4 }),
        m({ id: 2, used: 3, fontSize: 25 }),
        m({ id: 3, used: 1.92 }),
      ]),
    ).toEqual([]);
  });

  it('finds word spacing below 0.16em (ACT 9e45ec)', () => {
    const fail = m({ property: 'word-spacing', used: 2, fontSize: 20, declared: '2px' });
    expect(detectTextSpacingInlineImportant([fail])[0]?.failures[0]).toMatchObject({
      property: 'word-spacing',
      declared: '2px',
      required: 3.2,
    });
    const pass = m({ property: 'word-spacing', used: 4, fontSize: 25, declared: '4px' });
    expect(detectTextSpacingInlineImportant([pass])).toEqual([]);
  });

  it('finds a line height below 1.5 on text that wraps (ACT 78fd32 Failed Example 2)', () => {
    // line-height: 20px !important on 20px text, wrapping onto several lines.
    const [r] = detectTextSpacingInlineImportant([
      m({ property: 'line-height', declared: '20px', used: 20, fontSize: 20, lines: 4 }),
    ]);
    expect(r?.failures[0]).toMatchObject({ property: 'line-height', used: 20, required: 30 });
  });

  it('ignores a tight line height on a single line, and accepts 1.5 or more', () => {
    expect(
      detectTextSpacingInlineImportant([
        m({ property: 'line-height', used: 16, lines: 1 }),
        m({ id: 2, property: 'line-height', used: 30, fontSize: 20, lines: 4 }),
        m({ id: 3, property: 'line-height', used: 24, fontSize: 16, lines: 4 }),
      ]),
    ).toEqual([]);
  });

  it('gives one result per element with every property that fails', () => {
    const r = detectTextSpacingInlineImportant([
      m({}),
      m({ property: 'word-spacing', used: 0 }),
      m({ property: 'line-height', used: 24 }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]?.failures.map((f) => f.property)).toEqual(['letter-spacing', 'word-spacing']);
  });

  it('skips measures it cannot judge', () => {
    expect(
      detectTextSpacingInlineImportant([m({ fontSize: 0 }), m({ id: 2, used: Number.NaN })]),
    ).toEqual([]);
  });
});
