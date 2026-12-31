import { NEVER_PRESS_PHRASES } from '@clear-a11y/core';
import {
  AT_EXTRA_UNSAFE_PHRASES,
  isSafeToProbe,
  keepSafeToProbe,
  UNSAFE_CONTROL_NAME,
} from './safe-controls.js';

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
    expect(isSafeToProbe('Wiped clean towels')).toBe(true);
    expect(isSafeToProbe('Closet accounts')).toBe(true);
  });

  it('refuses the deleting names 3.3.4 asks about (#119)', () => {
    for (const name of ['Close my account', 'Wipe my data', 'WIPE ALL DATA', 'Close account'])
      expect(isSafeToProbe(name), name).toBe(false);
  });

  it('reads a long adversarial name quickly', () => {
    expect(isSafeToProbe(`${'close my '.repeat(50_000)}accoun`)).toBe(true);
    expect(isSafeToProbe(`${'w'.repeat(100_000)}ipe`)).toBe(true);
    expect(isSafeToProbe(`${'close my '.repeat(50_000)}account`)).toBe(false);
  });

  it('refuses every phrase of the never-press list every engine shares, and its own words (#119)', () => {
    for (const phrase of [...NEVER_PRESS_PHRASES, ...AT_EXTRA_UNSAFE_PHRASES]) {
      expect(isSafeToProbe(phrase), phrase).toBe(false);
      expect(new RegExp(UNSAFE_CONTROL_NAME.source, 'i').test(phrase), phrase).toBe(true);
    }
    // Words the shared list brought that this engine's own list lacked before.
    for (const name of ['Check out', 'Donate', 'Make payment', 'Clear my history', 'Log-out'])
      expect(isSafeToProbe(name), name).toBe(false);
  });

  it('sends a pattern into the page that reads any separator between words', () => {
    const inPage = new RegExp(UNSAFE_CONTROL_NAME.source, 'i');
    for (const name of [
      'send_message',
      'Log\u00a0out',
      'close-my-account',
      'Sign - out',
      'submit\torder',
      'btn_delete',
      'Clear\u00a0all\u00a0history',
    ]) {
      expect(inPage.test(name), name).toBe(true);
    }
    for (const name of ['Sender details', 'Ordering help', 'Closet accounts'])
      expect(inPage.test(name), name).toBe(false);
  });

  it('reads the names the page picked again in Node (#119)', () => {
    // The in-page pattern can't see these; the word reader can.
    expect(new RegExp(UNSAFE_CONTROL_NAME.source, 'i').test('Del\u200bete')).toBe(false);
    const picked = [
      { name: 'Del\u200bete' },
      { name: 'Ｓｅｎｄ' },
      { name: 'sİgn out' },
      { name: 'Load more' },
    ];
    expect(keepSafeToProbe(picked).map((b) => b.name)).toEqual(['Load more']);
  });

  it('reads every string the page tested, not only the name it kept', () => {
    const picked = [
      // An input button's name is its value; the page kept only `aria-label ?? innerText`.
      { name: '', tested: ['', '', 'Ｄｅｌｅｔｅ account'] },
      { name: 'More', tested: ['More', 'Del\u200bete account', ''] },
      { name: 'Load more', tested: ['', 'Load more', ''] },
    ];
    expect(keepSafeToProbe(picked, (b) => [b.name, ...b.tested]).map((b) => b.name)).toEqual([
      'Load more',
    ]);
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
