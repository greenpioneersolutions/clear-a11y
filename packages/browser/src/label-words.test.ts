import {
  hasUnspacedScript,
  labelWords,
  matchLabel,
  nameHasLabel,
  normalizeLabelText,
  stripTrailingShortcut,
} from './label-words.js';

describe('normalizeLabelText', () => {
  it('ignores case, punctuation, symbols and spacing, and folds full-width forms', () => {
    expect(normalizeLabelText('  Add to   Basket → ')).toBe('add to basket');
    expect(normalizeLabelText('E-mail me!')).toBe('e mail me');
    expect(normalizeLabelText('Ｓｅａｒｃｈ')).toBe('search');
  });
});

describe('hasUnspacedScript', () => {
  it('spots Japanese, Chinese and Thai, not Latin, Cyrillic or Arabic', () => {
    expect(hasUnspacedScript('検索')).toBe(true);
    expect(hasUnspacedScript('ログイン')).toBe(true);
    expect(hasUnspacedScript('搜索')).toBe(true);
    expect(hasUnspacedScript('ค้นหา')).toBe(true);
    expect(hasUnspacedScript('Search')).toBe(false);
    expect(hasUnspacedScript('Поиск')).toBe(false);
    expect(hasUnspacedScript('بحث')).toBe(false);
  });
});

describe('labelWords', () => {
  it('splits space-separated text on spaces, as before', () => {
    expect(labelWords('Search  products!')).toEqual(['search', 'products']);
    expect(labelWords('')).toEqual([]);
  });

  it('splits Japanese into words with Intl.Segmenter', () => {
    const words = labelWords('商品を検索', 'ja');
    expect(words).toContain('検索');
    expect(words.join('')).toBe('商品を検索');
  });

  it('splits Chinese and Thai into words', () => {
    expect(labelWords('搜索商品', 'zh')).toContain('搜索');
    expect(labelWords('ค้นหาสินค้า', 'th')).toContain('ค้นหา');
  });

  it('keeps Latin words whole inside mixed text', () => {
    expect(labelWords('Wi-Fi 設定', 'ja')).toEqual(expect.arrayContaining(['wi', 'fi']));
  });

  it('survives an invalid or hostile language tag', () => {
    expect(labelWords('商品を検索', 'not a tag!!')).toContain('検索');
    expect(labelWords('検索', 'x'.repeat(5000))).toEqual(['検索']);
  });

  it('stays fast on long adversarial text', () => {
    const start = Date.now();
    labelWords(`${'検'.repeat(50_000)} ${' '.repeat(50_000)}a`, 'ja');
    labelWords(`${'a '.repeat(50_000)}`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('matchLabel', () => {
  it('matches whole words in space-separated text: exact, at the start, or inside', () => {
    expect(matchLabel('Search', 'search')).toBe('exact');
    expect(matchLabel('Search', 'Search products')).toBe('prefix');
    expect(matchLabel('products', 'Search products')).toBe('contains');
    expect(matchLabel('Search', 'Research')).toBeUndefined();
    expect(matchLabel('Email me offers', 'Marketing consent')).toBeUndefined();
    expect(matchLabel('', 'anything')).toBeUndefined();
  });

  it('finds a Japanese label inside a longer name (#205)', () => {
    expect(matchLabel('検索', '商品を検索', 'ja')).toBe('contains');
    expect(matchLabel('検索', '検索', 'ja')).toBe('exact');
    expect(matchLabel('ログイン', 'ログインする', 'ja')).toBe('prefix');
    expect(matchLabel('検索', '商品を探す', 'ja')).toBeUndefined();
  });

  it('finds a Chinese label inside a longer name', () => {
    expect(matchLabel('搜索', '搜索商品', 'zh')).toBe('prefix');
    expect(matchLabel('购物车', '查看购物车', 'zh-CN')).toBe('contains');
    expect(matchLabel('搜索', '查找商品', 'zh')).toBeUndefined();
  });

  it('finds a Thai label inside a longer name', () => {
    expect(matchLabel('ค้นหา', 'ค้นหาสินค้า', 'th')).toBe('prefix');
    expect(matchLabel('ค้นหา', 'ไปที่หน้าแรก', 'th')).toBeUndefined();
  });

  it('accepts characters that start or end on a word boundary, not ones inside words', () => {
    // However the segmenter splits "東京都庁", the label starts where the name starts.
    expect(matchLabel('東京都', '東京都庁', 'ja')).toBeDefined();
    expect(nameHasLabel('東京都庁', '東京都', 'ja')).toBe(true);
  });

  it('does not fall back to characters for space-separated scripts', () => {
    expect(matchLabel('arch', 'Search')).toBeUndefined();
  });
});

describe('nameHasLabel', () => {
  it('treats an empty label as contained', () => {
    expect(nameHasLabel('anything', ' – ')).toBe(true);
  });

  it('works without a language', () => {
    expect(nameHasLabel('商品を検索', '検索')).toBe(true);
  });
});

describe('stripTrailingShortcut', () => {
  it('drops a keyboard shortcut shown at the end of a menu item', () => {
    expect(stripTrailingShortcut('Save Ctrl+S')).toBe('Save');
    expect(stripTrailingShortcut('Save  Ctrl + S')).toBe('Save');
    expect(stripTrailingShortcut('Rename F2')).toBe('Rename');
    expect(stripTrailingShortcut('New window ⇧⌘N')).toBe('New window');
    expect(stripTrailingShortcut('Close tab Ctrl+W')).toBe('Close tab');
    expect(stripTrailingShortcut('Quit Alt-F4')).toBe('Quit');
    expect(stripTrailingShortcut('Select all Ctrl+Shift+A')).toBe('Select all');
  });

  it('keeps labels that only look a little like shortcuts', () => {
    expect(stripTrailingShortcut('Sort A-Z')).toBe('Sort A-Z');
    expect(stripTrailingShortcut('New tab')).toBe('New tab');
    expect(stripTrailingShortcut('Go home')).toBe('Go home');
    expect(stripTrailingShortcut('Page 2')).toBe('Page 2');
    expect(stripTrailingShortcut('Ctrl+S')).toBe('Ctrl+S');
    expect(stripTrailingShortcut('F2')).toBe('F2');
  });

  it('stays fast on long adversarial text', () => {
    const start = Date.now();
    stripTrailingShortcut(`${'Ctrl+'.repeat(20_000)}S`);
    stripTrailingShortcut(`${'+ '.repeat(20_000)}S`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
