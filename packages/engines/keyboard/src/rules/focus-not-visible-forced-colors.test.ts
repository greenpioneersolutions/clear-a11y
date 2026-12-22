import {
  droppedIndicator,
  FORCED_COLORS_QUESTION,
  focusNotVisibleForcedColorsRule,
  forcedColorsCandidate,
  forcedColorsTier,
  ForcedColorsBudget,
  type IndicatorCss,
} from './focus-not-visible-forced-colors.js';

const css = (over: Partial<IndicatorCss> = {}): IndicatorCss => ({
  outline: false,
  shadow: false,
  background: false,
  ...over,
});

describe('keyboard/focus-not-visible-forced-colors', () => {
  it('has rule metadata', () => {
    expect(focusNotVisibleForcedColorsRule.id).toBe('keyboard/focus-not-visible-forced-colors');
    expect(focusNotVisibleForcedColorsRule.wcag).toEqual(['2.4.7']);
    expect(focusNotVisibleForcedColorsRule.tier).toBe('needs-review');
  });

  describe('forcedColorsCandidate', () => {
    it('picks a ring drawn only with a box shadow', () => {
      expect(forcedColorsCandidate(css({ shadow: true }))).toBe(true);
    });

    it('picks a focus style drawn only with a background color', () => {
      expect(forcedColorsCandidate(css({ background: true }))).toBe(true);
    });

    it('leaves out a stop that draws an outline, even a transparent one (C40)', () => {
      expect(forcedColorsCandidate(css({ outline: true, shadow: true }))).toBe(false);
      expect(forcedColorsCandidate(css({ outline: true, background: true }))).toBe(false);
    });

    it('leaves out a stop with neither a shadow nor a background (a border or an underline)', () => {
      expect(forcedColorsCandidate(css())).toBe(false);
    });

    it('leaves out a stop whose CSS was not read', () => {
      expect(forcedColorsCandidate(undefined)).toBe(false);
    });
  });

  describe('ForcedColorsBudget', () => {
    it('checks one stop per focus style', () => {
      const b = new ForcedColorsBudget(5);
      expect(b.decide('a', css({ shadow: true }))).toBe('check');
      expect(b.decide('a', css({ shadow: true }))).toBe('skip');
      expect(b.decide('b', css({ background: true }))).toBe('check');
      expect(b.count).toBe(2);
      expect(b.capped).toBe(0);
    });

    it('skips stops that are not candidates without using the budget', () => {
      const b = new ForcedColorsBudget(1);
      expect(b.decide('a', css({ outline: true, shadow: true }))).toBe('skip');
      expect(b.decide('b', css())).toBe('skip');
      expect(b.decide('c', css({ shadow: true }))).toBe('check');
    });

    it('counts candidate styles left unchecked once the cap is spent, once per style', () => {
      const b = new ForcedColorsBudget(1);
      expect(b.decide('a', css({ shadow: true }))).toBe('check');
      expect(b.decide('b', css({ shadow: true }))).toBe('cap');
      expect(b.decide('b', css({ shadow: true }))).toBe('skip');
      expect(b.decide('c', css({ background: true }))).toBe('cap');
      expect(b.capped).toBe(2);
      expect(b.count).toBe(1);
    });

    it('checks nothing with a cap of 0', () => {
      const b = new ForcedColorsBudget(0);
      expect(b.decide('a', css({ shadow: true }))).toBe('cap');
      expect(b.count).toBe(0);
    });
  });

  describe('forcedColorsTier', () => {
    it('asks a person when nothing changed in forced colors mode', () => {
      expect(forcedColorsTier('none')).toBe('needs-review');
    });

    it('reports nothing when something still changed', () => {
      expect(forcedColorsTier('visible')).toBeNull();
      expect(forcedColorsTier('weak')).toBeNull();
      expect(forcedColorsTier('hidden')).toBeNull();
    });
  });

  it('names what forced colors mode drops', () => {
    expect(droppedIndicator(css({ shadow: true }))).toBe('a box shadow');
    expect(droppedIndicator(css({ background: true }))).toBe('a background color');
    expect(droppedIndicator(css({ shadow: true, background: true }))).toBe(
      'a box shadow and a background color',
    );
  });

  it('ends the review question with a question mark', () => {
    expect(FORCED_COLORS_QUESTION.endsWith('?')).toBe(true);
  });
});
