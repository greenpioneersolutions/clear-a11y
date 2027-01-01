import { CAROUSEL_CONTRACT, classifyCarousels, type RawCarousel } from './carousel.js';

const raw = (over: Partial<RawCarousel> = {}): RawCarousel => ({
  root: '#trips',
  visible: true,
  slides: ['#s1', '#s2', '#s3'],
  next: '#next',
  pickers: ['#d1', '#d2', '#d3'],
  pickerTabs: false,
  ...over,
});

describe('classifyCarousels', () => {
  it('keeps a shown carousel with slides and a way to change them', () => {
    expect(classifyCarousels([raw()])).toEqual([
      {
        kind: 'carousel',
        selector: '#trips',
        carousel: { slides: ['#s1', '#s2', '#s3'], next: '#next', pickers: ['#d1', '#d2', '#d3'] },
      },
    ]);
  });

  it('skips hidden carousels, single slides and carousels with no control', () => {
    expect(
      classifyCarousels([
        raw({ visible: false }),
        raw({ slides: ['#s1'] }),
        raw({ next: null, pickers: [] }),
      ]),
    ).toEqual([]);
  });

  it('leaves pickers built as tabs to the tabs contract', () => {
    expect(classifyCarousels([raw({ pickerTabs: true })])[0]?.carousel?.pickers).toEqual([]);
  });
});

describe('CAROUSEL_CONTRACT', () => {
  it('links the APG carousel pattern and lists the keys it presses', () => {
    expect(CAROUSEL_CONTRACT.apg).toBe('https://www.w3.org/WAI/ARIA/apg/patterns/carousel/');
    expect(CAROUSEL_CONTRACT.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['click', 'Enter', 'Space', 'ArrowRight']),
    );
  });
});
