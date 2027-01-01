import type { TargetSizeInput } from '../rules/target-size.js';
import type { Box } from './geometry.js';
import type { RuleMatchLike } from './matched-styles.js';
import type { TargetFixFacts } from './probe.js';
import {
  describeSizeRules,
  judgeTrial,
  needsSpacing,
  planTargetGrow,
  sizeRules,
  spacingShift,
  targetSizeFix,
  type SizeRule,
} from './target-fix.js';

const rule = (
  selector: string,
  props: [string, string][],
  styleSheetId = 's1',
  origin = 'regular',
): RuleMatchLike => ({
  rule: {
    selectorList: { text: selector },
    origin,
    styleSheetId,
    style: {
      cssProperties: props.map(([name, value], i) => ({
        name,
        value,
        range: { startLine: 43 + i },
      })),
    },
  },
});

const sheets = new Map([
  ['s1', { sourceURL: 'https://shop.test/css/chips.css', isInline: false, startLine: 0 }],
  ['s2', { sourceURL: 'https://shop.test/', isInline: true, startLine: 6 }],
]);

const facts = (over: Partial<TargetFixFacts> = {}): TargetFixFacts => ({
  display: 'inline-block',
  boxSizing: 'content-box',
  padX: 0,
  padY: 0,
  replaced: false,
  movable: true,
  ...over,
});

const box = (x: number, y: number, width: number, height = width): Box => ({
  x,
  y,
  width,
  height,
});

describe('sizeRules', () => {
  it('names the width and height rule from a style sheet file, with the custom property', () => {
    const found = sizeRules(
      {
        matchedCSSRules: [
          rule('button', [['padding', '1px 6px']], 'ua', 'user-agent'),
          rule('.chip-remove', [
            ['width', 'var(--chip-icon)'],
            ['height', 'var(--chip-icon)'],
            ['color', '#1a1a1a'],
          ]),
        ],
      },
      sheets,
    );
    expect(found).toEqual([
      {
        property: 'width',
        value: 'var(--chip-icon)',
        selector: '.chip-remove',
        source: 'chips.css line 44',
        sheet: { url: 'https://shop.test/css/chips.css', line: 44 },
        customProperty: '--chip-icon',
      },
      {
        property: 'height',
        value: 'var(--chip-icon)',
        selector: '.chip-remove',
        source: 'chips.css line 45',
        sheet: { url: 'https://shop.test/css/chips.css', line: 45 },
        customProperty: '--chip-icon',
      },
    ]);
  });

  it("names the page's own <style> and the style attribute", () => {
    const found = sizeRules(
      {
        matchedCSSRules: [rule('.card-icon', [['width', '14px']], 's2')],
        inlineStyle: { cssProperties: [{ name: 'padding', value: '0' }] },
      },
      sheets,
    );
    expect(found.map((r) => [r.property, r.selector, r.source])).toEqual([
      ['width', '.card-icon', "the page's <style> (line 50)"],
      ['padding', 'style attribute', undefined],
    ]);
  });

  it('names a shorthand as written, not the longhands CDP expands it to', () => {
    const shorthand: RuleMatchLike = {
      rule: {
        selectorList: { text: '.card-icon' },
        origin: 'regular',
        styleSheetId: 's2',
        style: {
          cssProperties: [
            { name: 'width', value: '14px', range: { startLine: 15 } },
            { name: 'padding', value: '0', range: { startLine: 15 } },
            { name: 'padding-top', value: '0px' },
            { name: 'padding-left', value: '0px' },
          ],
        },
      },
    };
    const found = sizeRules({ matchedCSSRules: [shorthand] }, sheets);
    expect(found.map((r) => `${r.property}: ${r.value}`)).toEqual(['width: 14px', 'padding: 0']);
    expect(describeSizeRules(found)).toBe(
      "`.card-icon { width: 14px; padding: 0 }` in the page's <style> (line 22)",
    );
  });

  it('falls back to the font size and line height when nothing sets the box', () => {
    const found = sizeRules(
      {
        matchedCSSRules: [
          rule('#pager a', [
            ['font-size', '10px'],
            ['line-height', '12px'],
          ]),
        ],
      },
      sheets,
    );
    expect(found.map((r) => `${r.property}: ${r.value}`)).toEqual([
      'font-size: 10px',
      'line-height: 12px',
    ]);
  });

  it('returns nothing when only the browser sets the size', () => {
    expect(
      sizeRules({ matchedCSSRules: [rule('a', [['width', '10px']], 'ua', 'user-agent')] }, sheets),
    ).toEqual([]);
  });
});

describe('planTargetGrow', () => {
  it('asks for a minimum size on the short axes only', () => {
    expect(planTargetGrow(box(0, 0, 14), facts())?.css).toBe('min-width: 24px; min-height: 24px');
    expect(planTargetGrow(box(0, 0, 40, 14), facts())?.css).toBe('min-height: 24px');
  });

  it('leaves out padding and border with content-box sizing', () => {
    const plan = planTargetGrow(box(0, 0, 16), facts({ padX: 4, padY: 2.5 }));
    expect(plan?.declarations).toEqual([
      ['min-width', '20px'],
      ['min-height', '21.5px'],
    ]);
    expect(planTargetGrow(box(0, 0, 16), facts({ boxSizing: 'border-box', padX: 4 }))?.css).toBe(
      'min-width: 24px; min-height: 24px',
    );
  });

  it('makes a non-replaced inline box an inline block so the minimum applies', () => {
    expect(planTargetGrow(box(0, 0, 12), facts({ display: 'inline' }))?.css).toBe(
      'display: inline-block; min-width: 24px; min-height: 24px',
    );
    expect(planTargetGrow(box(0, 0, 12), facts({ display: 'inline', replaced: true }))?.css).toBe(
      'min-width: 24px; min-height: 24px',
    );
  });

  it('has nothing to add for a box that is big enough', () => {
    expect(planTargetGrow(box(0, 0, 24), facts())).toBeUndefined();
  });
});

describe('spacingShift', () => {
  it('moves a small icon away from a small neighbor until the circles are 24px apart', () => {
    // Two 14px icons 4px apart: centers 18px apart, so 6px more.
    expect(spacingShift(box(22, 8, 14), { box: box(4, 8, 14), undersized: true })).toEqual({
      dx: 6,
      dy: 0,
      px: 6,
      axis: 'x',
    });
    expect(spacingShift(box(4, 8, 14), { box: box(22, 8, 14), undersized: true })?.dx).toBe(-6);
  });

  it('moves a small icon until its circle clears a large neighbor box', () => {
    // A 14px icon 2px below a 28px-tall button: its center is 9px from the button's edge and
    // must be 12px away.
    expect(spacingShift(box(0, 30, 14), { box: box(0, 0, 40, 28), undersized: false })).toEqual({
      dx: 0,
      dy: 3,
      px: 3,
      axis: 'y',
    });
  });

  it('is undefined when already clear', () => {
    expect(spacingShift(box(0, 0, 14), { box: box(40, 0, 14), undersized: true })).toBeUndefined();
  });
});

describe('judgeTrial', () => {
  const t = (id: number, b: Box, over: Partial<TargetSizeInput> = {}): TargetSizeInput => ({
    id,
    box: b,
    ancestors: [],
    ...over,
  });
  // The card corner: favourite (1) and remove (2), 14px each, 4px apart.
  const targets = [t(1, box(0, 8, 14)), t(2, box(18, 8, 14))];
  const before = new Set([1, 2]);

  it('clears a target grown to 24px that overlaps nothing', () => {
    const r = judgeTrial(targets, 1, new Map([[1, box(-10, 8, 24)]]), before);
    expect(r).toEqual({ box: box(-10, 8, 24), clears: true, overlaps: [], newFailures: [] });
  });

  it('says when the grown target overlaps its neighbor', () => {
    const r = judgeTrial(targets, 2, new Map([[2, box(8, 8, 24)]]), before);
    expect(r).toMatchObject({ clears: true, overlaps: [1] });
  });

  it('lists a target that passed before and fails once the fix moves it', () => {
    const three = [...targets, t(3, box(60, 8, 14))];
    const r = judgeTrial(
      three,
      1,
      new Map([
        [1, box(0, 8, 24)],
        [3, box(40, 8, 14)],
      ]),
      before,
    );
    expect(r?.newFailures).toEqual([3]);
  });

  it('judges the target by its own box and moves the other hit areas with their boxes', () => {
    const withHit = [
      t(1, box(0, 0, 14), { hitBox: box(-2, -2, 18) }),
      t(2, box(40, 0, 14), { hitBox: box(35, -5, 24) }),
    ];
    const r = judgeTrial(
      withHit,
      1,
      new Map([
        [1, box(0, 0, 14)],
        [2, box(18, 0, 14)],
      ]),
      new Set([1]),
    );
    // The neighbor's 24px hit area moved with it to x=13, overlapping the target's box.
    expect(r?.overlaps).toEqual([2]);
    expect(r?.clears).toBe(false);
  });

  it('never compares a target with one that contains it', () => {
    const nested = [t(1, box(0, 0, 14), { ancestors: [2] }), t(2, box(0, 0, 40))];
    expect(judgeTrial(nested, 1, new Map([[1, box(0, 0, 24)]]), new Set())?.overlaps).toEqual([]);
  });

  it('is undefined when the target was not measured', () => {
    expect(judgeTrial(targets, 1, new Map(), before)).toBeUndefined();
  });
});

describe('needsSpacing', () => {
  it('is true when the grow fix could not be tried, overlapped, or did not clear', () => {
    expect(needsSpacing(undefined)).toBe(true);
    const ok = { box: box(0, 0, 24), clears: true, overlaps: [], newFailures: [] };
    expect(needsSpacing(ok)).toBe(false);
    expect(needsSpacing({ ...ok, overlaps: [2] })).toBe(true);
    expect(needsSpacing({ ...ok, clears: false })).toBe(true);
  });
});

describe('targetSizeFix', () => {
  const rules: SizeRule[] = [
    {
      property: 'width',
      value: 'var(--chip-icon)',
      selector: '.chip-remove',
      source: 'chips.css line 44',
      customProperty: '--chip-icon',
    },
    {
      property: 'height',
      value: 'var(--chip-icon)',
      selector: '.chip-remove',
      source: 'chips.css line 44',
      customProperty: '--chip-icon',
    },
  ];
  const grow = {
    declarations: [
      ['min-width', '24px'],
      ['min-height', '24px'],
    ] as [string, string][],
    css: 'min-width: 24px; min-height: 24px',
  };

  it('names the rule, the token and the verified size fix', () => {
    const text = targetSizeFix({
      grow,
      rules,
      growCheck: { width: 24, height: 24, clears: true, overlaps: [], newFailures: [] },
    });
    expect(text).toContain(
      'add `min-width: 24px; min-height: 24px` to the rule that sets its size',
    );
    expect(text).toContain(
      'set by `.chip-remove { width: var(--chip-icon); height: var(--chip-icon) }` in chips.css line 44',
    );
    expect(text).toContain('custom property --chip-icon');
    expect(text).toContain('made the target 24 x 24 CSS px and it overlapped no other target');
    expect(text).not.toMatch(/\b(passes|conforms|compliant)\b/i);
  });

  it('says when growing in place overlaps a neighbor, and gives the tried spacing fix', () => {
    const text = targetSizeFix({
      grow,
      rules: [],
      growCheck: {
        width: 24,
        height: 24,
        clears: true,
        overlaps: ['#trip-favorite'],
        newFailures: [],
      },
      spacing: {
        px: 6,
        neighbor: '#trip-favorite',
        check: { width: 14, height: 14, clears: true, overlaps: [], newFailures: [] },
      },
    });
    expect(text).toContain('add `min-width: 24px; min-height: 24px`, or padding');
    expect(text).toContain('then overlapped #trip-favorite');
    expect(text).toContain('leave 6px more space between it and #trip-favorite');
    expect(text).toContain('moving it 6px, it cleared the spacing test and overlapped no other');
  });

  it('says when the size fix did not clear and when it made another target fail', () => {
    const text = targetSizeFix({
      grow,
      rules: [],
      growCheck: { width: 14, height: 14, clears: false, overlaps: [], newFailures: ['#a', '#b'] },
    });
    expect(text).toContain('left the target at 14 x 14 CSS px');
    expect(text).toContain('brought #a, #b close enough to fail the spacing test');
  });

  it('notes the padding and border when the minimum is under 24px', () => {
    expect(
      targetSizeFix({
        grow: { declarations: [['min-width', '20px']], css: 'min-width: 20px' },
        rules: [],
      }),
    ).toContain('its padding and border make up the rest of 24px');
  });

  it('caps long lists of targets', () => {
    const text = targetSizeFix({
      grow,
      rules: [],
      growCheck: {
        width: 24,
        height: 24,
        clears: true,
        overlaps: ['#a', '#b', '#c', '#d', '#e'],
        newFailures: [],
      },
    });
    expect(text).toContain('#a, #b, #c and 2 more');
  });

  it('groups declarations of one rule on different lines, at the first line', () => {
    const sheet = (line: number) => ({ url: 'https://shop.test/css/chips.css', line });
    const [width, height] = rules as [SizeRule, SizeRule];
    expect(
      describeSizeRules([
        { ...width, source: 'chips.css line 44', sheet: sheet(44) },
        { ...height, source: 'chips.css line 45', sheet: sheet(45) },
        { property: 'padding', value: '0', selector: 'style attribute' },
      ]),
    ).toBe(
      "`.chip-remove { width: var(--chip-icon); height: var(--chip-icon) }` in chips.css line 44 and the element's style attribute (`padding: 0`)",
    );
  });

  it('cuts a very long selector or value', () => {
    const long = 'x'.repeat(5000);
    const text = describeSizeRules([{ property: 'width', value: long, selector: long }]);
    expect(text.length).toBeLessThan(400);
  });
});
