import { findingId } from './finding.js';
import { colorSchemeOfState, DARK_SCHEME_STATE, isColorSchemeState } from './color-scheme.js';

describe('colour-scheme states (#504)', () => {
  it('reads the scheme from a page state', () => {
    expect(colorSchemeOfState(DARK_SCHEME_STATE)).toBe('dark');
    expect(colorSchemeOfState('default')).toBe('light');
    expect(colorSchemeOfState('menu:open#nav')).toBe('light');
    expect(isColorSchemeState('color-scheme:dark')).toBe(true);
    expect(isColorSchemeState('default')).toBe(false);
    expect(isColorSchemeState('checkout/basket')).toBe(false);
  });

  it('gives the same element a different finding id in each scheme', () => {
    const base = {
      ruleId: 'static/color-contrast',
      target: { selector: '#total' },
      page: { url: 'https://example.com/', state: 'default', viewport: 'desktop' },
    };
    const dark = { ...base, page: { ...base.page, state: DARK_SCHEME_STATE } };
    expect(findingId(dark)).not.toBe(findingId(base));
  });
});
