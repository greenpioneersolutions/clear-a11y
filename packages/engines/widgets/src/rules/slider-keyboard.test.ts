import { evaluateSlider, sliderKeyboardRule, type SliderObservation } from './slider-keyboard.js';

const obs = (over: Partial<SliderObservation>): SliderObservation => ({
  slider: '#volume',
  tabbable: true,
  min: 0,
  max: 10,
  nav: [
    { key: 'start', valueNow: 5, look: 'a' },
    { key: 'ArrowRight', valueNow: 6, look: 'b' },
    { key: 'ArrowUp', valueNow: 7, look: 'c' },
    { key: 'Home', valueNow: 0, look: 'd' },
    { key: 'End', valueNow: 10, look: 'e' },
  ],
  ...over,
});

describe('widgets/slider-keyboard', () => {
  it('has rule metadata', () => {
    expect(sliderKeyboardRule.id).toBe('widgets/slider-keyboard');
    expect(sliderKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('accepts the APG slider', () => {
    expect(evaluateSlider(obs({}))).toEqual([]);
  });

  it('reports a slider outside the Tab sequence', () => {
    expect(evaluateSlider(obs({ tabbable: false, nav: [] }))).toMatchObject([
      { tier: 'violation', wcag: ['2.1.1'] },
    ]);
  });

  it('reports a slider no key moves', () => {
    const still = ['start', 'ArrowRight', 'ArrowUp', 'Home', 'End'].map((key) => ({
      key,
      valueNow: 5,
      look: 'a',
    }));
    expect(evaluateSlider(obs({ nav: still }))).toMatchObject([
      { tier: 'violation', wcag: ['2.1.1'] },
    ]);
  });

  it('reports a thumb that moves while aria-valuenow stays', () => {
    const visual = ['start', 'ArrowRight', 'ArrowUp', 'Home', 'End'].map((key, i) => ({
      key,
      valueNow: 5,
      look: String(i),
    }));
    expect(evaluateSlider(obs({ nav: visual }))).toMatchObject([
      { tier: 'violation', wcag: ['4.1.2'] },
    ]);
  });

  it('asks about Home and End that do not jump to the ends', () => {
    const nav = obs({}).nav.map((s) => (s.key === 'Home' ? { ...s, valueNow: 6 } : s));
    const [p] = evaluateSlider(obs({ nav }));
    expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.1.1'] });
    expect(p?.message).toContain('Home does not set the minimum (0)');
    expect(p?.question).toMatch(/\?$/);
  });
});
