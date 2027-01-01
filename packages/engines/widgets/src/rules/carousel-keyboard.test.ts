import {
  carouselKeyboardRule,
  evaluateCarousel,
  type CarouselObservation,
} from './carousel-keyboard.js';

const obs = (over: Partial<CarouselObservation> = {}): CarouselObservation => ({
  carousel: '#trips',
  slideCount: 3,
  initial: { shown: 0, marked: [true, false, false] },
  clicked: { control: '#next', before: 0, after: 1, marked: [false, true, false] },
  keys: [{ control: '#next', key: 'Enter', changed: true }],
  pickers: ['#dot-1', '#dot-2', '#dot-3'],
  pickerState: true,
  ...over,
});

describe('widgets/carousel-keyboard', () => {
  it('has rule metadata', () => {
    expect(carouselKeyboardRule.id).toBe('widgets/carousel-keyboard');
    expect(carouselKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('accepts the APG carousel', () => {
    expect(evaluateCarousel(obs())).toEqual([]);
  });

  it('reports slides a click changes but no key does', () => {
    const [p] = evaluateCarousel(
      obs({
        keys: [
          { control: '#trips', key: 'ArrowRight', changed: false },
          { control: '#next', key: 'Enter', changed: false },
          { control: '#next', key: 'Space', changed: false },
        ],
      }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#trips' });
    expect(p!.message).toContain(
      'pressing ArrowRight, Enter, Space on its controls changes nothing',
    );
  });

  it('says so when no control can take focus', () => {
    const [p] = evaluateCarousel(obs({ keys: [] }));
    expect(p!.message).toContain('none of its controls can take focus');
  });

  it('reports nothing when no click changes the slide', () => {
    expect(evaluateCarousel(obs({ clicked: null, keys: [] }))).toEqual([]);
  });

  it('reports a picker that keeps marking the old slide', () => {
    const [p] = evaluateCarousel(
      obs({ clicked: { control: '#next', before: 0, after: 1, marked: [true, false, false] } }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['4.1.2'], selector: '#dot-2' });
    expect(p!.message).toContain('still marks slide 1 (#dot-1)');
  });

  it('reports a picker that marks another slide at load', () => {
    const [p] = evaluateCarousel(obs({ initial: { shown: 2, marked: [true, false, false] } }));
    expect(p).toMatchObject({ wcag: ['4.1.2'], selector: '#dot-1' });
  });

  it('leaves pickers without an ARIA state, or not one per slide, alone', () => {
    const stale = { control: '#next', before: 0, after: 1, marked: [true, false, false] };
    expect(evaluateCarousel(obs({ pickerState: false, clicked: stale }))).toEqual([]);
    expect(evaluateCarousel(obs({ pickers: ['#dot-1', '#dot-2'], clicked: stale }))).toEqual([]);
  });
});
