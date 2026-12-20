import { detectLabelInName, labelInNameRule } from './label-in-name.js';

const base = {
  role: 'button',
  name: 'Find products',
  nameSource: 'aria-label',
  visibleLabel: 'Search',
};

describe('at/label-in-name', () => {
  it('has rule metadata', () => {
    expect(labelInNameRule.id).toBe('at/label-in-name');
    expect(labelInNameRule.wcag).toEqual(['2.5.3']);
  });

  it('detects a visible label missing from the accessible name', () => {
    expect(detectLabelInName(base)).toBe(true);
    expect(
      detectLabelInName({ ...base, role: 'textbox', nameSource: 'aria-labelledby', name: 'Query' }),
    ).toBe(true);
  });

  it('finds a label in a script without spaces inside a longer name (#205)', () => {
    expect(
      detectLabelInName({ ...base, name: '商品を検索', visibleLabel: '検索', lang: 'ja' }),
    ).toBe(false);
    expect(detectLabelInName({ ...base, name: '搜索商品', visibleLabel: '搜索', lang: 'zh' })).toBe(
      false,
    );
    expect(
      detectLabelInName({ ...base, name: 'ค้นหาสินค้า', visibleLabel: 'ค้นหา', lang: 'th' }),
    ).toBe(false);
    expect(
      detectLabelInName({ ...base, name: '商品を探す', visibleLabel: '検索', lang: 'ja' }),
    ).toBe(true);
  });

  it('lets a menu item leave the keyboard shortcut it shows out of its name', () => {
    const item = { role: 'menuitem', nameSource: 'aria-label', visibleLabel: 'Save Ctrl+S' };
    expect(detectLabelInName({ ...item, name: 'Save' })).toBe(false);
    expect(detectLabelInName({ ...item, name: 'Store document' })).toBe(true);
    // A button's visible text is its label, shortcut-looking or not.
    expect(detectLabelInName({ ...item, role: 'button', name: 'Save' })).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(detectLabelInName({ ...base, name: 'Search products' })).toBe(false);
    expect(detectLabelInName({ ...base, name: 'search, products!' })).toBe(false);
    expect(detectLabelInName({ ...base, nameSource: 'contents', name: 'Search' })).toBe(false);
  });

  it('does not take the value a combobox, slider or text box shows for its label', () => {
    // APG select-only combobox: "Region" labels it (aria-labelledby), "All regions" is its value.
    const combo = { role: 'combobox', name: 'Region', nameSource: 'aria-labelledby' };
    expect(
      detectLabelInName({ ...combo, visibleLabel: 'All regions', labelFromContent: true }),
    ).toBe(false);
    expect(
      detectLabelInName({
        role: 'slider',
        name: 'Distance',
        nameSource: 'aria-label',
        visibleLabel: '25 km',
        labelFromContent: true,
      }),
    ).toBe(false);
    // A <label> is still the label of a text field or combobox.
    expect(detectLabelInName({ ...combo, visibleLabel: 'Area', labelFromContent: false })).toBe(
      true,
    );
    // Roles named from content still have their label in their own text.
    expect(detectLabelInName({ ...base, labelFromContent: true })).toBe(true);
  });

  it('skips icon-only controls and one-character symbols', () => {
    expect(detectLabelInName({ ...base, visibleLabel: '' })).toBe(false);
    expect(detectLabelInName({ ...base, visibleLabel: 'X', name: 'Close' })).toBe(false);
    expect(detectLabelInName({ ...base, visibleLabel: '→', name: 'Next' })).toBe(false);
  });

  it('lets a hint in parentheses at the end stay out of the name (ACT 2ee8b8, Passed Example 14)', () => {
    const hinted = { ...base, name: 'Search by date', visibleLabel: 'Search by date (YYYY-MM-DD)' };
    expect(detectLabelInName(hinted)).toBe(false);
    // Only a trailing hint: words in parentheses elsewhere are part of the label.
    expect(detectLabelInName({ ...base, name: 'Order now', visibleLabel: 'Order (two) now' })).toBe(
      true,
    );
    // The hint doesn't excuse a name that lacks the rest of the label.
    expect(
      detectLabelInName({
        ...base,
        name: 'Find by day',
        visibleLabel: 'Search by date (YYYY-MM-DD)',
      }),
    ).toBe(true);
  });

  it('checks names from content only when hidden text sits inside the label', () => {
    const contents = { role: 'button', nameSource: 'contents', name: 'Buy this tent now' };
    expect(detectLabelInName({ ...contents, visibleLabel: 'Buy now', hiddenText: true })).toBe(
      true,
    );
    // Hidden words at the end keep the visible words together.
    expect(
      detectLabelInName({
        ...contents,
        name: 'Read more about delivery times',
        visibleLabel: 'Read more',
        hiddenText: true,
      }),
    ).toBe(false);
    // No hidden text: images' alt text and other content differences are not this rule's business.
    expect(detectLabelInName({ ...contents, visibleLabel: 'Buy now' })).toBe(false);
    // Fields are named by their labels, not their content.
    expect(
      detectLabelInName({
        ...contents,
        role: 'textbox',
        visibleLabel: 'Buy now',
        hiddenText: true,
      }),
    ).toBe(false);
  });

  it('reads a label drawn with CSS like any other text', () => {
    expect(
      detectLabelInName({ ...base, name: 'Join mailing list', visibleLabel: 'Subscribe' }),
    ).toBe(true);
  });
});
