import {
  evaluateRadioGroup,
  radioGroupKeyboardRule,
  type RadioGroupObservation,
  type RadioStep,
} from './radio-group-keyboard.js';

const step = (key: string, focused: string | null, checked: string[], look = 'a'): RadioStep => ({
  key,
  focused,
  checked,
  look,
});

const obs = (over: Partial<RadioGroupObservation>): RadioGroupObservation => ({
  group: '#size',
  radios: 3,
  tabbableRadios: 1,
  nav: [
    step('start', '#s', ['#s']),
    step('ArrowDown', '#m', ['#m'], 'b'),
    step('ArrowDown', '#l', ['#l'], 'c'),
    step(' ', '#l', ['#l'], 'c'),
  ],
  ...over,
});

describe('widgets/radio-group-keyboard', () => {
  it('has rule metadata', () => {
    expect(radioGroupKeyboardRule.id).toBe('widgets/radio-group-keyboard');
    expect(radioGroupKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('accepts the APG radio group', () => {
    expect(evaluateRadioGroup(obs({}))).toEqual([]);
  });

  it('reports a group with no Tab stop', () => {
    expect(evaluateRadioGroup(obs({ tabbableRadios: 0, nav: [] }))).toMatchObject([
      { tier: 'violation', wcag: ['2.1.1'] },
    ]);
  });

  it('reports one Tab stop whose arrows and Space do nothing', () => {
    const still = ['start', 'ArrowDown', 'ArrowDown', ' '].map((k) => step(k, '#s', []));
    const [p] = evaluateRadioGroup(obs({ nav: still }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
    expect(p?.message).toContain('Only 1 of 3 radios');
  });

  it('reports a checked look that aria-checked does not follow', () => {
    const visual = ['start', 'ArrowDown', 'ArrowDown', ' '].map((k, i) =>
      step(k, '#s', ['#s'], String(i)),
    );
    expect(evaluateRadioGroup(obs({ nav: visual }))).toMatchObject([
      { tier: 'violation', wcag: ['4.1.2'] },
    ]);
  });

  it('asks about Tab-only groups', () => {
    const still = ['start', 'ArrowDown', 'ArrowDown', ' '].map((k) => step(k, '#s', []));
    expect(evaluateRadioGroup(obs({ tabbableRadios: 3, nav: still }))).toMatchObject([
      { tier: 'needs-review' },
    ]);
  });
});
