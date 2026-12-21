import type { VoiceControl } from '../lib/types.js';
import { detectNoMatch, noMatchRule, noMatchTier } from './no-match.js';

const c = (
  selector: string,
  name: string,
  visibleLabel: string,
  labelSource: VoiceControl['labelSource'] = 'content',
  role = 'button',
): VoiceControl => ({ selector, name, visibleLabel, labelSource, role, tag: 'button' });

describe('voice/no-match', () => {
  it('has rule metadata', () => {
    expect(noMatchRule.id).toBe('voice/no-match');
    expect(noMatchRule.wcag).toEqual(['2.5.3']);
    expect(noMatchRule.tier).toBe('likely');
  });

  it('flags a field whose adjacent text is not in its name', () => {
    const offers = c('#offers', 'Marketing consent', 'Email me offers', 'adjacent', 'checkbox');
    expect(detectNoMatch(offers, [offers])).toEqual({ phrase: 'Email me offers', reaches: [] });
  });

  it('says which control the phrase reaches instead', () => {
    const search = c('#search', 'Find products', 'Search');
    const tips = c('#tips', 'Search tips', 'Search tips', 'content', 'link');
    expect(detectNoMatch(search, [search, tips])).toEqual({ phrase: 'Search', reaches: [tips] });
  });

  it('does not flag names that start with or contain the visible label', () => {
    const a = c('#a', 'Search products', 'Search');
    const b = c('#b', 'Text me delivery updates by SMS', 'Text me delivery updates', 'adjacent');
    const d = c('#d', 'Place order and pay', 'Place order');
    expect(detectNoMatch(a, [a, b, d])).toBeUndefined();
    expect(detectNoMatch(b, [a, b, d])).toBeUndefined();
    expect(detectNoMatch(d, [a, b, d])).toBeUndefined();
  });

  it('counts a control offered among numbered choices as reachable', () => {
    const plain = c('#a', 'Read more', 'Read more', 'content', 'link');
    const labelled = c('#b', 'Read more about the roadmap', 'Read more', 'content', 'link');
    expect(detectNoMatch(labelled, [plain, labelled])).toBeUndefined();
  });

  it('accepts any line of a long label (cards say their first line)', () => {
    const card = c(
      '#card',
      'Ridge trail guide',
      'Ridge trail guide\nTwelve kilometres along the ridge with views over the valley',
    );
    expect(detectNoMatch(card, [card])).toBeUndefined();
  });

  it('skips icons, symbols, unnamed controls and controls without a visible label', () => {
    const icon = c('#x', 'Close', '×');
    const bold = c('#b', 'Bold', 'B');
    const unnamed = c('#u', '', 'Go');
    const none = c('#n', 'Email', '', 'none', 'textbox');
    for (const x of [icon, bold, unnamed, none]) expect(detectNoMatch(x, [x])).toBeUndefined();
  });

  it('flags text beside a field that nothing connects to it (#205)', () => {
    const gift = {
      ...c('#gift', 'Message', 'Gift message', 'nearby', 'textbox'),
      labelAmbiguous: false,
    };
    expect(detectNoMatch(gift, [gift])).toEqual({ phrase: 'Gift message', reaches: [] });
  });

  it("leaves nearby text alone when the name holds the field's placeholder instead", () => {
    const q = {
      ...c('#q', 'Recipe name', 'Step 2', 'nearby', 'searchbox'),
      otherLabels: ['Recipe name'],
    };
    expect(detectNoMatch(q, [q])).toBeUndefined();
  });

  it('says the command of a menu item without its keyboard shortcut', () => {
    const rename = c('#rename', 'Change file name', 'Rename F2', 'content', 'menuitem');
    expect(detectNoMatch(rename, [rename])).toEqual({ phrase: 'Rename', reaches: [] });
    const save = c('#save', 'Save', 'Save Ctrl+S', 'content', 'menuitem');
    expect(detectNoMatch(save, [save])).toBeUndefined();
    // Not for buttons: their visible text is the label.
    const button = c('#b', 'Save', 'Save Ctrl+S');
    expect(detectNoMatch(button, [button])).toBeDefined();
  });

  it('finds labels in scripts written without spaces inside longer names', () => {
    const ja = { ...c('#ja', '商品を検索', '検索'), lang: 'ja' };
    const zh = { ...c('#zh', '搜索商品', '搜索'), lang: 'zh' };
    const th = { ...c('#th', 'ค้นหาสินค้า', 'ค้นหา'), lang: 'th' };
    for (const x of [ja, zh, th]) expect(detectNoMatch(x, [x])).toBeUndefined();
    const wrong = { ...c('#w', '商品を探す', '検索'), lang: 'ja' };
    expect(detectNoMatch(wrong, [wrong])).toEqual({ phrase: '検索', reaches: [] });
  });
});

describe('noMatchTier', () => {
  it('is likely for labels the control owns or that clearly belong to it', () => {
    expect(noMatchTier(c('#a', 'x', 'Search'))).toBe('likely');
    expect(noMatchTier(c('#b', 'x', 'Email', 'label', 'textbox'))).toBe('likely');
    expect(noMatchTier(c('#c', 'x', 'Email', 'adjacent', 'checkbox'))).toBe('likely');
    expect(
      noMatchTier({ ...c('#d', 'x', 'Gift', 'nearby', 'textbox'), labelAmbiguous: false }),
    ).toBe('likely');
  });

  it('asks a person when the label is a placeholder or nearby text that may not be the label', () => {
    expect(noMatchTier(c('#e', 'x', 'Search', 'placeholder', 'textbox'))).toBe('needs-review');
    expect(
      noMatchTier({ ...c('#f', 'x', 'Gift', 'nearby', 'textbox'), labelAmbiguous: true }),
    ).toBe('needs-review');
    expect(noMatchTier(c('#g', 'x', 'Gift', 'nearby', 'textbox'))).toBe('needs-review');
  });
});
