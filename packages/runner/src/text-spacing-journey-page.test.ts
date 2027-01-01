import { checkedIdentity, checkedMeasure } from './text-spacing-journey-page.js';

// `readTarget` runs in the page's own JavaScript: a page can replace `String.prototype.slice` or
// `Array.prototype.join`, so what comes back is checked again in Node.
describe('page reads of the text spacing journey check, checked in Node', () => {
  it('keeps a measure with known hit values, booleans and a short covering selector', () => {
    expect(
      checkedMeasure({
        inView: true,
        clipped: 0,
        scrolls: 'yes',
        hit: 'other',
        coveredBy: '#note',
      }),
    ).toEqual({ inView: true, clipped: false, scrolls: false, hit: 'other', coveredBy: '#note' });
    expect(checkedMeasure({ inView: true, hit: 'self', coveredBy: '#x' })).toEqual({
      inView: true,
      clipped: false,
      scrolls: false,
      hit: 'self',
    });
  });

  it('drops a measure with an unknown hit, and a covering selector that is not short text', () => {
    expect(checkedMeasure({ inView: true, hit: 'planted' })).toBeUndefined();
    expect(checkedMeasure('text')).toBeUndefined();
    expect(checkedMeasure(null)).toBeUndefined();
    const huge = checkedMeasure({ inView: true, hit: 'other', coveredBy: 'x'.repeat(1_100_000) });
    expect(huge?.coveredBy).toHaveLength(300);
    expect(
      checkedMeasure({ inView: true, hit: 'other', coveredBy: { toString: () => 'x' } }),
    ).toEqual({ inView: true, clipped: false, scrolls: false, hit: 'other' });
  });

  it('keeps an identity with a string selector, a letters-only role and a short name', () => {
    expect(checkedIdentity({ selector: '#continue', role: 'link', name: 'Continue' })).toEqual({
      selector: '#continue',
      role: 'link',
      name: 'Continue',
    });
    const long = checkedIdentity({
      selector: 's'.repeat(5_000),
      role: 'link" onclick',
      name: 'n'.repeat(1_100_000),
    });
    expect(long?.selector).toHaveLength(300);
    expect(long?.role).toBeUndefined();
    expect(long?.name).toHaveLength(200);
  });

  it('drops an identity whose selector is not text', () => {
    expect(checkedIdentity({ selector: { planted: true }, role: 'link' })).toBeUndefined();
    expect(checkedIdentity({ selector: '', name: 'Continue' })).toBeUndefined();
    expect(checkedIdentity(undefined)).toBeUndefined();
  });
});
