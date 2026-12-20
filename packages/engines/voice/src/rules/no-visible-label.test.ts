import { detectNoVisibleLabel, noVisibleLabelRule } from './no-visible-label.js';

describe('voice/no-visible-label', () => {
  it('has rule metadata', () => {
    expect(noVisibleLabelRule.id).toBe('voice/no-visible-label');
    expect(noVisibleLabelRule.tier).toBe('needs-review');
    // An icon-only control shows no text, so 2.5.3 Label in Name does not apply (#205).
    expect(noVisibleLabelRule.wcag).toEqual(['2.4.6']);
  });

  it('flags an icon-only button whose name is not a conventional icon word', () => {
    expect(detectNoVisibleLabel({ role: 'button', name: 'Size guide', visibleLabel: '' })).toBe(
      true,
    );
    expect(detectNoVisibleLabel({ role: 'link', name: 'Compare prices', visibleLabel: '⇄' })).toBe(
      true,
    );
  });

  it('does not flag visible labels, conventional icons, unnamed controls or fields', () => {
    expect(
      detectNoVisibleLabel({ role: 'button', name: 'Size guide', visibleLabel: 'Size guide' }),
    ).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: 'Close search', visibleLabel: '×' })).toBe(
      false,
    );
    expect(detectNoVisibleLabel({ role: 'button', name: 'Bold', visibleLabel: 'B' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'link', name: 'GitHub', visibleLabel: '' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: '', visibleLabel: '' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'textbox', name: 'Search', visibleLabel: '' })).toBe(false);
    // A digit is a label people say: pager links, calendar days.
    expect(detectNoVisibleLabel({ role: 'link', name: 'Page 2', visibleLabel: '2' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: 'June 3', visibleLabel: '3' })).toBe(false);
  });
});
