import {
  captionHoldsText,
  isExempt,
  leftOutBeforeOcr,
  nameWords,
  namesSite,
  type OcrImageContext,
} from './exclusions.js';

const img = (over: Partial<OcrImageContext> = {}): OcrImageContext => ({
  element: 'img',
  alt: 'Offer',
  decorative: false,
  title: '',
  fileName: 'coats-offer-text.png',
  hints: '',
  linkedHome: false,
  firstInHeader: false,
  figcaption: null,
  width: 600,
  height: 150,
  ...over,
});

const words = (...list: string[]) => list.map((text) => ({ text, confidence: 95 }));

describe('leftOutBeforeOcr', () => {
  it('reads an ordinary banner', () => {
    expect(leftOutBeforeOcr(img(), [])).toBe(false);
  });

  it('leaves out images too small for readable words', () => {
    expect(leftOutBeforeOcr(img({ width: 31 }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ height: 11 }), [])).toBe(true);
  });

  it('leaves out logos and brand marks, however they are marked', () => {
    expect(leftOutBeforeOcr(img({ alt: 'Brightside logo' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ fileName: 'toplogo.png' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ hints: 'navbar-brand' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ firstInHeader: true }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ linkedHome: true, alt: 'Brightside Bakery' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ alt: 'Brightside Bakery' }), ['Brightside Bakery'])).toBe(true);
    expect(leftOutBeforeOcr(img({ alt: 'Brightside Bakery home' }), ['Brightside Bakery'])).toBe(
      true,
    );
  });

  it('still reads an image linked home whose alt is "Home"', () => {
    expect(leftOutBeforeOcr(img({ linkedHome: true, alt: 'Home' }), [])).toBe(false);
  });

  it('leaves out charts, maps, photos and screenshots', () => {
    expect(leftOutBeforeOcr(img({ alt: 'Sales chart for 2026' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ title: 'Map of the shop' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ fileName: 'team-photo.jpg' }), [])).toBe(true);
    expect(leftOutBeforeOcr(img({ alt: 'Screenshot of the checkout' }), [])).toBe(true);
  });
});

describe('isExempt, nameWords and namesSite', () => {
  it('splits file names and classes into words', () => {
    expect(nameWords('siteLogo_2x.png')).toEqual(['site', 'logo', 'x', 'png']);
    expect(isExempt({ alt: null, title: '', fileName: 'sitelogo.svg', hints: '' })).toBe(true);
    expect(isExempt({ alt: 'Sale', title: '', fileName: 'sale.png', hints: 'promo' })).toBe(false);
  });

  it('matches the site name alone or with "home"', () => {
    expect(namesSite('Trail Shop', ['Trail Shop'])).toBe(true);
    expect(namesSite('trail shop homepage', ['Trail Shop'])).toBe(true);
    expect(namesSite('Trail Shop winter sale', ['Trail Shop'])).toBe(false);
    expect(namesSite('', ['Trail Shop'])).toBe(false);
  });

  it('stays linear on a long file name', () => {
    expect(nameWords(`${'aA'.repeat(50_000)}.png`).length).toBeLessThanOrEqual(200);
  });
});

describe('captionHoldsText', () => {
  it('is true when a figure caption holds most of the words read', () => {
    const read = words('Open', 'every', 'day', 'from', 'eight', 'till', 'six');
    expect(captionHoldsText({ figcaption: 'Open every day from eight till six' }, read)).toBe(true);
    expect(captionHoldsText({ figcaption: 'Open every day from eight' }, read)).toBe(true);
    expect(captionHoldsText({ figcaption: 'Our opening hours' }, read)).toBe(false);
  });

  it('is false outside a figure or without words', () => {
    expect(captionHoldsText({ figcaption: null }, words('Open'))).toBe(false);
    expect(captionHoldsText({ figcaption: 'Open' }, [])).toBe(false);
  });
});
