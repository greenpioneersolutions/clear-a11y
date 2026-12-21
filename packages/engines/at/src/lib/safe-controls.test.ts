import { isSafeToProbe, UNSAFE_CONTROL_NAME } from './safe-controls.js';

describe('isSafeToProbe', () => {
  it('allows searching, filtering and counting controls', () => {
    for (const name of [
      'Search products',
      'Filter by colour: Blue',
      'Sort by',
      'Quantity',
      'Message (200 characters)',
      'In stock only',
      'Load more',
    ])
      expect(isSafeToProbe(name)).toBe(true);
  });

  it('refuses anything that may delete, buy, send or sign out', () => {
    for (const name of [
      'Delete account',
      'Remove item',
      'Pay now',
      'Buy',
      'Log out',
      'Sign out',
      'Logout',
      'Subscribe to the newsletter',
      'Place order',
      'Send message',
      'Close account',
    ])
      expect(isSafeToProbe(name)).toBe(false);
  });

  it('matches whole words only', () => {
    expect(isSafeToProbe('Payment history filter')).toBe(true);
    expect(isSafeToProbe('Bordered layout')).toBe(true);
  });

  it('can be sent into the page as a source string', () => {
    expect(new RegExp(UNSAFE_CONTROL_NAME.source, 'i').test('Remove')).toBe(true);
  });

  it('keeps the buttons the button probe presses on the status, toggle and disclosure pages', () => {
    // Names from fixtures/site/at/status-message*.html, toggle-*.html and disclosure pages: the
    // button probe must still press them after its safe-control filter.
    for (const name of [
      'Save draft',
      'Add to cart',
      'Apply coupon',
      'Save to favourites',
      'Copy share link',
      'Renew my loans',
      'Hold my place in the queue',
      'Delivery options',
      'Weekly digest',
      'Favourite',
      'Play episode',
    ])
      expect(isSafeToProbe(name)).toBe(true);
  });

  it('keeps the button probe off destructive, buying and navigating buttons', () => {
    for (const name of [
      'Remove Waxed cotton jacket from basket',
      'Cancel order 1042',
      'Delete draft',
      'Checkout',
      'Submit order',
      'Log out of your account',
    ])
      expect(isSafeToProbe(name)).toBe(false);
  });

  it('runs in linear time on a long adversarial name', () => {
    const long = `${'sign '.repeat(20_000)}x`;
    const started = Date.now();
    expect(isSafeToProbe(long)).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
