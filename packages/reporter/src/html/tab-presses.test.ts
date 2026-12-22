import { createFinding } from '@clear-a11y/core';
import { renderFinding } from './finding.js';
import { tabPressesOf, tabPressesText } from './tab-presses.js';

const withData = (data: Record<string, unknown>) => ({ evidence: { data } });

describe('tabPressesOf', () => {
  it('reads the counts engine-keyboard records', () => {
    expect(
      tabPressesOf(withData({ tabPresses: { withoutSkip: 9, withSkip: 3, enter: 1 } })),
    ).toEqual({ withoutSkip: 9, withSkip: 3, enter: 1 });
    expect(
      tabPressesOf(withData({ tabPresses: { withoutSkip: 9, withSkip: null, enter: 0 } })),
    ).toEqual({ withoutSkip: 9, withSkip: null, enter: 0 });
  });

  it('ignores missing or malformed counts', () => {
    expect(tabPressesOf({ evidence: {} })).toBeUndefined();
    expect(tabPressesOf(withData({ tabPresses: 'many' }))).toBeUndefined();
    expect(
      tabPressesOf(withData({ tabPresses: { withoutSkip: -1, withSkip: null } })),
    ).toBeUndefined();
    expect(
      tabPressesOf(withData({ tabPresses: { withoutSkip: 4, withSkip: 'x' } })),
    ).toBeUndefined();
    expect(
      tabPressesOf(withData({ tabPresses: { withoutSkip: 4.5, withSkip: null } })),
    ).toBeUndefined();
  });
});

describe('tabPressesText', () => {
  it('compares the presses with and without the skip link', () => {
    expect(tabPressesText({ withoutSkip: 12, withSkip: 3, enter: 1 })).toBe(
      '12 Tab presses from the top of the page to the content without the skip link; 3 Tab presses and 1 Enter press with it.',
    );
  });

  it('says when there is no skip link', () => {
    expect(tabPressesText({ withoutSkip: 1, withSkip: null, enter: 0 })).toBe(
      '1 Tab press from the top of the page to the content. No skip link to shorten it.',
    );
  });
});

describe('renderFinding', () => {
  it('shows the key presses of a 2.4.1 finding', () => {
    const finding = createFinding({
      ruleId: 'keyboard/skip-link-missing',
      wcag: ['2.4.1'],
      tier: 'likely',
      confidence: 0.8,
      engine: 'engine-keyboard',
      page: { url: 'https://shop.test/' },
      target: { selector: '#site-header' },
      message: 'Keyboard users must press Tab 8 times to get past this navigation.',
      evidence: { data: { tabPresses: { withoutSkip: 9, withSkip: null, enter: 0 } } },
    });
    const html = renderFinding({ finding, n: 1, rule: undefined });
    expect(html).toContain('<dt>Key presses</dt><dd>9 Tab presses from the top of the page');
    const other = renderFinding({ finding: { ...finding, evidence: {} }, n: 2, rule: undefined });
    expect(other).not.toContain('Key presses');
  });
});
