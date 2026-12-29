import { pressableOnPage } from './reflow.js';

describe('pressableOnPage (flow pages, ADR 0035)', () => {
  it('never presses a commit-like control on a page a recorded flow reached', () => {
    for (const name of ['Place order', 'Pay £20', 'Delete account', 'check out', 'Sign out']) {
      expect(pressableOnPage(true, name), name).toBe(false);
    }
  });

  it('presses other controls there, and every control on other pages', () => {
    expect(pressableOnPage(true, 'Menu')).toBe(true);
    expect(pressableOnPage(true, 'Payment details')).toBe(true);
    expect(pressableOnPage(true, 'Next')).toBe(true);
    expect(pressableOnPage(false, 'Place order')).toBe(true);
    expect(pressableOnPage(undefined, 'Delete')).toBe(true);
  });
});
