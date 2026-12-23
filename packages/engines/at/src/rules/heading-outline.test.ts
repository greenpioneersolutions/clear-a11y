import {
  asksOutlineQuestion,
  genericHeading,
  outlineProblems,
  outlineText,
  parseHeading,
  sectionLead,
} from '../lib/spoken.js';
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

  it('marks a skip to the only heading below the top level as lone, which does not ask', () => {
    // GOV.UK test pages: an h1 title, then a single h4 and its content.
    const lone = [
      { level: 1, name: 'Uninformative link text' },
      { level: 4, name: 'Polar bear' },
    ];
    expect(outlineProblems(lone)).toEqual([
      { kind: 'skipped', heading: lone[1], previous: lone[0], lone: true },
    ]);
    expect(outlineProblems(lone).some(asksOutlineQuestion)).toBe(false);
    // A page that starts below h1 has its own top level.
    expect(
      outlineProblems([
        { level: 2, name: 'Delivery' },
        { level: 5, name: 'Couriers' },
      ]).some(asksOutlineQuestion),
    ).toBe(false);
  });

  it('still asks when the skipped heading has sibling or child sections', () => {
    // The seeded page: h2 sections with an h4 between them, so the missing h3 breaks the nesting.
    const seeded = [
      { level: 1, name: 'Ridge runner trail shoe' },
      { level: 2, name: 'Description' },
      { level: 4, name: 'Specifications' },
      { level: 2, name: 'Reviews' },
    ];
    expect(outlineProblems(seeded)).toEqual([
      { kind: 'skipped', heading: seeded[2], previous: seeded[1] },
    ]);
    expect(outlineProblems(seeded).some(asksOutlineQuestion)).toBe(true);
    // An h1 straight to h4 with more headings below it.
    for (const rest of [
      [{ level: 5, name: 'Sizes' }],
      [{ level: 4, name: 'Returns' }],
      [{ level: 2, name: 'Reviews' }],
    ]) {
      const outline = [{ level: 1, name: 'Shoes' }, { level: 4, name: 'Delivery' }, ...rest];
      const problems = outlineProblems(outline).filter((p) => p.kind === 'skipped');
      expect(problems[0]).toEqual({ kind: 'skipped', heading: outline[1], previous: outline[0] });
      expect(problems.some(asksOutlineQuestion)).toBe(true);
    }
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

  it('finds the same heading twice at one level in one section', () => {
    const outline = [
      { level: 1, name: 'Shoes' },
      { level: 2, name: 'Details' },
      { level: 2, name: 'Reviews' },
      { level: 2, name: 'details' },
    ];
    expect(outlineProblems(outline).filter((p) => p.kind === 'duplicate')).toEqual([
      { kind: 'duplicate', heading: outline[3], first: outline[1], parent: outline[0] },
    ]);
  });

  it('accepts long headings that repeat, as items of a list do', () => {
    const outline = [
      { level: 2, name: 'Likely' },
      { level: 3, name: 'Image has no alt text in the header' },
      { level: 3, name: 'Image has no alt text in the header' },
    ];
    expect(outlineProblems(outline)).toEqual([]);
  });

  it('accepts the same heading in different sections or at different levels', () => {
    const outline = [
      { level: 2, name: 'Trail shoe' },
      { level: 3, name: 'Specifications' },
      { level: 2, name: 'Road shoe' },
      { level: 3, name: 'Specifications' },
      { level: 4, name: 'Specifications' },
    ];
    expect(outlineProblems(outline)).toEqual([]);
  });

  it('tells template leftovers and numbered headings from vague words and real topics', () => {
    expect(genericHeading('Heading 2')).toBe('placeholder');
    expect(genericHeading('Untitled')).toBe('placeholder');
    expect(genericHeading('Lorem ipsum dolor sit')).toBe('placeholder');
    expect(genericHeading('Section 1')).toBe('numbered');
    expect(genericHeading('Part II:')).toBe('numbered');
    expect(genericHeading('Item #3')).toBe('numbered');
    expect(genericHeading('More')).toBe('vague');
    expect(genericHeading('Details')).toBe('vague');
    for (const name of ['Price', 'Reviews', 'Weather', 'Step 1', 'Chapter 3', 'More ways to pay'])
      expect(genericHeading(name)).toBeUndefined();
  });

  it('asks about numbered headings, but leaves template leftovers to at/template-text-left', () => {
    const numbered = [
      { level: 1, name: 'Help' },
      { level: 2, name: 'Section 1' },
    ];
    expect(outlineProblems(numbered).some(asksOutlineQuestion)).toBe(true);
    const leftover = [
      { level: 1, name: 'Help' },
      { level: 2, name: 'Heading 2' },
    ];
    const problems = outlineProblems(leftover);
    expect(problems).toEqual([{ kind: 'generic', heading: leftover[1], wording: 'placeholder' }]);
    expect(problems.some(asksOutlineQuestion)).toBe(false);
  });

  it('reads generic wording fast on long input', () => {
    const start = performance.now();
    expect(genericHeading(`section ${':'.repeat(50_000)}`)).toBe('vague');
    expect(genericHeading('word '.repeat(50_000))).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('quotes the first sentence of the section under a heading', () => {
    const items = [
      { index: 0, phrase: 'heading, Section 1, level 2', selector: '#s1' },
      { index: 1, phrase: 'Section 1', selector: '#s1', text: true },
      { index: 2, phrase: 'end of heading, Section 1, level 2', selector: '#s1' },
      {
        index: 3,
        phrase: 'Orders arrive in 3 to 5 days. Track them in',
        selector: 'p',
        text: true,
      },
      { index: 4, phrase: 'link, your account', selector: 'a' },
      { index: 5, phrase: 'heading, Section 2, level 2', selector: '#s2' },
      { index: 6, phrase: 'Returns are free', selector: 'p', text: true },
    ];
    expect(sectionLead(items, '#s1')).toBe('Orders arrive in 3 to 5 days.');
    expect(sectionLead(items, '#s2')).toBe('Returns are free');
    expect(sectionLead(items, '#nope')).toBeUndefined();
  });
});
