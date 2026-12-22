import {
  AROUND_AT,
  MAX_AROUND_PHRASE,
  formatSpokenAround,
  spokenAround,
  type AroundStop,
} from './spoken-around.js';

const stops = (...phrases: Array<string | [string, 'at']>): AroundStop[] =>
  phrases.map((p) => (typeof p === 'string' ? { phrase: p } : { phrase: p[0], at: true }));

describe('spokenAround', () => {
  it('keeps the element and up to three stops on each side', () => {
    const around = spokenAround(
      stops(
        'banner',
        'navigation, Main',
        'link, Home',
        'link, Shop',
        'end of navigation, Main',
        ['button, Menu', 'at'],
        'heading, Shop, level 1',
        'Shop',
        'end of heading, Shop, level 1',
        'paragraph',
      ),
    );
    expect(around).toEqual({
      before: ['link, Home', 'link, Shop', 'end of navigation, Main'],
      at: ['button, Menu'],
      moreAt: 0,
      after: ['heading, Shop, level 1', 'Shop', 'end of heading, Shop, level 1'],
    });
  });

  it('keeps every stop inside the element, in order', () => {
    const around = spokenAround(
      stops(
        'link, Home',
        ['list', 'at'],
        ['listitem, level 1, position 1, set size 1', 'at'],
        ['Socks', 'at'],
        ['end of list', 'at'],
        'contentinfo',
      ),
    );
    expect(around?.at).toEqual([
      'list',
      'listitem, level 1, position 1, set size 1',
      'Socks',
      'end of list',
    ]);
    expect(around?.after).toEqual(['contentinfo']);
  });

  it('caps the element stops and counts the rest', () => {
    const many = Array.from({ length: AROUND_AT + 4 }, (_, i): [string, 'at'] => [
      `item ${i}`,
      'at',
    ]);
    const around = spokenAround(stops(...many));
    expect(around?.at).toHaveLength(AROUND_AT);
    expect(around?.moreAt).toBe(4);
    expect(formatSpokenAround(around!).split('\n').at(-1)).toBe('This element: (4 more items)');
  });

  it('takes the other limits from the options', () => {
    const around = spokenAround(stops('a', 'b', ['c', 'at'], 'd', 'e'), {
      before: 1,
      after: 0,
    });
    expect(around).toEqual({ before: ['b'], at: ['c'], moreAt: 0, after: [] });
  });

  it('is undefined when the reading never reached the element', () => {
    expect(spokenAround(stops('link, Home', 'button, Menu'))).toBeUndefined();
    expect(spokenAround([])).toBeUndefined();
  });

  it('is undefined when the element said nothing but white space', () => {
    expect(spokenAround(stops('link, Home', ['  \n ', 'at']))).toBeUndefined();
  });

  it('says a button as real screen readers do, without its value', () => {
    const around = spokenAround([
      { phrase: 'button, Cancel, cancel', at: true, buttonValue: 'cancel' },
    ]);
    expect(around?.at).toEqual(['button, Cancel']);
  });

  it('collapses white space, skips empty phrases and clips long ones', () => {
    const long = 'word '.repeat(500);
    const around = spokenAround(stops('link,\n  Home', '   ', [long, 'at']));
    expect(around?.before).toEqual(['link, Home']);
    expect(around?.at[0]?.length).toBe(MAX_AROUND_PHRASE);
    expect(around?.at[0]?.endsWith('…')).toBe(true);
  });

  it('stays fast on a long adversarial phrase', () => {
    const evil = ' \t'.repeat(200_000) + 'x';
    const started = performance.now();
    const around = spokenAround([{ phrase: evil, at: true }]);
    expect(performance.now() - started).toBeLessThan(500);
    // Bounded before the white space is collapsed: the tail past the bound is never read.
    expect(around).toBeUndefined();
  });
});

describe('formatSpokenAround', () => {
  it('writes one line per stop, saying where each one is', () => {
    expect(
      formatSpokenAround({
        before: ['link, Home'],
        at: ['button, Menu, collapsed'],
        moreAt: 0,
        after: ['heading, Shop, level 1'],
      }),
    ).toBe(
      'Before: link, Home\nThis element: button, Menu, collapsed\nAfter: heading, Shop, level 1',
    );
  });

  it('counts one left-out stop in the singular', () => {
    expect(formatSpokenAround({ before: [], at: ['list'], moreAt: 1, after: [] })).toBe(
      'This element: list\nThis element: (1 more item)',
    );
  });
});
