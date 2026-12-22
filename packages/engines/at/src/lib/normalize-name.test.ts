import { hasReadableText, nameContainsLabel, normalizeName } from './normalize-name.js';

describe('normalizeName', () => {
  it('ignores case, whitespace and punctuation', () => {
    expect(normalizeName('  Search,   Products! ')).toBe('search products');
    expect(normalizeName('Add to cart →')).toBe('add to cart');
  });
});

describe('nameContainsLabel', () => {
  it('matches whole words in any position', () => {
    expect(nameContainsLabel('Search products', 'Search')).toBe(true);
    expect(nameContainsLabel('Go to search', 'search')).toBe(true);
    expect(nameContainsLabel('Find products', 'Search')).toBe(false);
    // "Sea" is not a whole-word match inside "Search".
    expect(nameContainsLabel('Search', 'Sea')).toBe(false);
  });

  it('treats an empty label as contained', () => {
    expect(nameContainsLabel('Close', '')).toBe(true);
  });

  it('finds words of scripts written without spaces (Japanese, Chinese, Thai; #205)', () => {
    expect(nameContainsLabel('商品を検索', '検索', 'ja')).toBe(true);
    expect(nameContainsLabel('搜索商品', '搜索', 'zh')).toBe(true);
    expect(nameContainsLabel('ค้นหาสินค้า', 'ค้นหา', 'th')).toBe(true);
    expect(nameContainsLabel('商品を探す', '検索', 'ja')).toBe(false);
  });
});

describe('hasReadableText', () => {
  it('needs a letter or a digit', () => {
    expect(hasReadableText('…')).toBe(false);
    expect(hasReadableText('3')).toBe(true);
  });
});
