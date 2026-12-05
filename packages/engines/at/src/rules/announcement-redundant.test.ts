import { findRedundancies, isDoubled, spokenText, type SpokenItem } from '../lib/spoken.js';
import { announcementRedundantRule } from './announcement-redundant.js';

const it_ = (index: number, phrase: string, selector: string, text = false): SpokenItem => ({
  index,
  phrase,
  selector,
  text,
});

describe('at/announcement-redundant', () => {
  it('has rule metadata', () => {
    expect(announcementRedundantRule.id).toBe('at/announcement-redundant');
    expect(announcementRedundantRule.tier).toBe('needs-review');
  });

  it('reads the text out of a phrase and spots doubled names', () => {
    expect(spokenText('link, Cart Cart')).toBe('Cart Cart');
    expect(spokenText('image, Jane Doe')).toBe('Jane Doe');
    expect(isDoubled('Cart Cart')).toBe(true);
    expect(isDoubled('Jane Doe, Jane Doe')).toBe(true);
    expect(isDoubled('Bye bye now')).toBe(false);
    expect(isDoubled('Cart')).toBe(false);
  });

  it('finds a doubled link name once, not again for the image inside it', () => {
    const items = [
      it_(0, 'link, Cart Cart', '#cart'),
      it_(1, 'image, Cart', '#cart > img'),
      it_(2, 'Cart', '#cart', true),
      it_(3, 'end of link, Cart Cart', '#cart'),
    ];
    expect(findRedundancies(items)).toEqual([{ kind: 'doubled-name', item: items[0] }]);
  });

  it('finds an image whose alt text is repeated by the text after it', () => {
    const items = [
      it_(0, 'image, Jane Doe', '#photo'),
      it_(1, 'paragraph', '#name'),
      it_(2, 'Jane Doe', '#name', true),
    ];
    expect(findRedundancies(items)).toEqual([{ kind: 'repeated', item: items[0], text: items[2] }]);
  });

  it('finds link names past 25 words', () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
    const [r] = findRedundancies([it_(0, `link, ${long}`, '#card')]);
    expect(r).toMatchObject({ kind: 'verbose', words: 30 });
  });

  it('accepts decorative images and distinct text', () => {
    expect(
      findRedundancies([
        it_(0, 'image, Portrait of Jane Doe on a beach', '#photo'),
        it_(1, 'Jane Doe', '#name', true),
        it_(2, 'link, Cart', '#cart'),
      ]),
    ).toEqual([]);
  });
});
