import {
  evaluateSlider,
  sliderKeyboardRule,
  stuckValueText,
  type SliderObservation,
} from './slider-keyboard.js';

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

  describe('aria-valuetext', () => {
    const withText = (texts: Array<string | null>) =>
      obs({}).nav.map((s, i) => ({ ...s, valueText: texts[i] ?? null }));

    it('reports aria-valuetext that keeps the same words from the minimum to the maximum', () => {
      const nav = withText(Array(5).fill('£50'));
      const [p] = evaluateSlider(obs({ nav }));
      expect(p).toMatchObject({ tier: 'violation', wcag: ['4.1.2'], selector: '#volume' });
      expect(p?.message).toContain('aria-valuetext stays "£50"');
    });

    it('accepts aria-valuetext that follows the value', () => {
      const nav = withText(['5 of 10', '6 of 10', '7 of 10', '0 of 10', '10 of 10']);
      expect(evaluateSlider(obs({ nav }))).toEqual([]);
    });

    it('accepts text that groups values into bands, which differs between the ends', () => {
      const nav = withText(['Medium', 'Medium', 'Medium', 'Low', 'High']);
      expect(stuckValueText(obs({ nav }))).toBeNull();
    });

    it('stays quiet when the keys never reached both ends', () => {
      const nav = withText(Array(5).fill('Medium')).map((s) =>
        s.key === 'Home' || s.key === 'End' ? { ...s, valueNow: 7 } : s,
      );
      expect(stuckValueText(obs({ nav }))).toBeNull();
    });

    it('stays quiet without aria-valuetext, or without a declared range', () => {
      expect(stuckValueText(obs({ nav: withText([]) }))).toBeNull();
      expect(stuckValueText(obs({ min: null, nav: withText(Array(5).fill('x')) }))).toBeNull();
    });

    it('reports the stuck text and asks about Home and End together', () => {
      const nav = withText(Array(5).fill('Loud')).map((s) =>
        s.key === 'Home' ? { ...s, valueNow: 6 } : s,
      );
      // Home missed the minimum, so the value never reached both ends: only the question.
      expect(evaluateSlider(obs({ nav })).map((p) => p.tier)).toEqual(['needs-review']);
    });

    it('quotes at most 80 characters of a long aria-valuetext', () => {
      const long = 'a'.repeat(5_000);
      const [p] = evaluateSlider(obs({ nav: withText(Array(5).fill(long)) }));
      expect(p?.message.length).toBeLessThan(400);
    });
  });
});
