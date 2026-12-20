import {
  carouselMoved,
  detectReflowTwoDimensional,
  isCarouselControlName,
  isNextControlName,
  REFLOW_TWO_DIMENSIONAL_QUESTION,
  reflowTwoDimensionalRule,
} from './reflow-two-dimensional.js';

describe('visual/reflow-two-dimensional', () => {
  it('has rule metadata and a yes/no question', () => {
    expect(reflowTwoDimensionalRule.id).toBe('visual/reflow-two-dimensional');
    expect(reflowTwoDimensionalRule.wcag).toEqual(['1.4.10']);
    expect(reflowTwoDimensionalRule.tier).toBe('needs-review');
    expect(REFLOW_TWO_DIMENSIONAL_QUESTION).toMatch(/\?$/);
  });

  it('flags a horizontally scrolling region of ordinary content', () => {
    expect(detectReflowTwoDimensional({ clientWidth: 288, scrollWidth: 900, exempt: false })).toBe(
      true,
    );
  });

  it('does not flag a scrolling data table or a region that fits', () => {
    expect(detectReflowTwoDimensional({ clientWidth: 288, scrollWidth: 900, exempt: true })).toBe(
      false,
    );
    expect(detectReflowTwoDimensional({ clientWidth: 288, scrollWidth: 289, exempt: false })).toBe(
      false,
    );
  });

  it('does not ask about a carousel whose next button really scrolls it', () => {
    const region = { clientWidth: 288, scrollWidth: 900, exempt: false };
    expect(detectReflowTwoDimensional({ ...region, workingCarousel: true })).toBe(false);
    expect(detectReflowTwoDimensional({ ...region, workingCarousel: false })).toBe(true);
    expect(carouselMoved(0, 288)).toBe(true);
    expect(carouselMoved(0, 0.5)).toBe(false);
  });

  it('recognizes previous and next controls by name', () => {
    for (const name of [
      'Next slide',
      'Previous',
      'prev',
      'Go back',
      '›',
      '←',
      ' » ',
      'Scroll forward',
    ])
      expect(isCarouselControlName(name), name).toBe(true);
    for (const name of [
      '',
      'Backpack',
      'Read the next chapter of a very long story that goes on and on and on',
      'Buy now',
    ])
      expect(isCarouselControlName(name), name).toBe(false);
    expect(isNextControlName('Next slide')).toBe(true);
    expect(isNextControlName('›')).toBe(true);
    expect(isNextControlName('Previous slide')).toBe(false);
  });

  it('reads a long adversarial name in linear time', () => {
    const name = `${'a-'.repeat(50_000)}!`;
    const start = Date.now();
    expect(isCarouselControlName(name)).toBe(false);
    expect(isNextControlName(name)).toBe(false);
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});
