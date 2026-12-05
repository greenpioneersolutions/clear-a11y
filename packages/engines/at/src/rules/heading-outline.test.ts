import { outlineProblems, outlineText, parseHeading } from '../lib/spoken.js';
import { headingOutlineRule } from './heading-outline.js';

describe('at/heading-outline', () => {
  it('has rule metadata', () => {
    expect(headingOutlineRule.id).toBe('at/heading-outline');
    expect(headingOutlineRule.wcag).toEqual(['1.3.1', '2.4.6']);
    expect(headingOutlineRule.tier).not.toBe('violation');
  });

  it('parses what heading navigation announces', () => {
    expect(parseHeading('heading, Shop, level 1')).toEqual({ level: 1, name: 'Shop' });
    expect(parseHeading('heading, Size, fit and care, level 3')).toEqual({
      level: 3,
      name: 'Size, fit and care',
    });
    expect(parseHeading('heading, level 2')).toEqual({ level: 2, name: '' });
    expect(parseHeading('link, Home')).toBeUndefined();
  });

  it('finds empty headings and levels that skip', () => {
    const outline = [
      { level: 1, name: 'Shop' },
      { level: 3, name: 'Offers' },
      { level: 2, name: '' },
      { level: 2, name: 'Basket' },
    ];
    expect(outlineProblems(outline)).toEqual([
      { kind: 'skipped', heading: outline[1], previous: outline[0] },
      { kind: 'empty', heading: outline[2] },
    ]);
    expect(outlineText(outline)).toBe('h1 Shop\n    h3 Offers\n  h2 (empty)\n  h2 Basket');
  });

  it('accepts going back up any number of levels, and a page that starts below h1', () => {
    expect(
      outlineProblems([
        { level: 2, name: 'News' },
        { level: 3, name: 'Today' },
        { level: 4, name: 'Weather' },
        { level: 2, name: 'Sport' },
      ]),
    ).toEqual([]);
  });
});
