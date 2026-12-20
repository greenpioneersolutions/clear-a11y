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
});
