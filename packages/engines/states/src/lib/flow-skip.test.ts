import {
  candidateStillSafe,
  MAX_SKIPPED_CONTROLS,
  recheckPicked,
  uniqueSkipped,
  withoutCommitLike,
} from './discover.js';
import {
  COMMIT_PHRASES,
  DESTRUCTIVE_NAME,
  DESTRUCTIVE_NAME_CHECK,
  isCommitLikeName,
  isDestructiveName,
  nameWords,
  recheckNames,
} from './safety.js';

describe('isCommitLikeName (flow pages, ADR 0035)', () => {
  it.each([
    'Place order',
    'PLACE ORDER',
    'place  order',
    'Pay £20.00',
    'Pay now',
    'Buy',
    'Purchase',
    'Delete',
    'Remove item',
    'Close account',
    'Cancel subscription',
    'Transfer funds',
    'Send payment',
    'Confirm order',
    'Check out',
    'Checkout',
    'Sign out',
    'Remove: The Accessible Web',
    'Order',
    'Place your order',
    'Cancel',
    'Submit',
    'Submit payment',
    'Send',
    'Confirm booking',
    'Reserve',
    'Book now',
    'Clear basket',
    'Reset',
    'Discard draft',
    'Logout',
    'Pl\u200bace or\u200bder',
  ])('matches "%s"', (name) => {
    expect(isCommitLikeName(name)).toBe(true);
  });

  it.each([
    'Payment details',
    'Removed items',
    'Buyer protection',
    'Ordering help',
    'Show delivery options',
    'Add to basket',
    'Continue',
    'Sign in',
    'Your account',
    'Place',
    'Orders',
    'Booking history',
    '',
  ])('does not match "%s"', (name) => {
    expect(isCommitLikeName(name)).toBe(false);
  });

  it('splits names into lower-case words of letters and digits', () => {
    expect(nameWords('Pay £20.00 — now!')).toEqual(['pay', '20', '00', 'now']);
    expect(nameWords('Überweisung senden')).toEqual(['überweisung', 'senden']);
    expect(nameWords('   ')).toEqual([]);
    // Combining marks stay in their word, decomposed text is composed, zero-width marks vanish.
    expect(nameWords('Cafe\u0301 menu')).toEqual(['café', 'menu']);
    expect(nameWords('de\u200blete')).toEqual(['delete']);
    expect(nameWords('or\u00adder now')).toEqual(['order', 'now']);
  });

  it('covers every word engine-at treats as unsafe to probe', () => {
    for (const name of [
      'Delete',
      'Remove',
      'Discard',
      'Clear',
      'Cancel',
      'Unsubscribe',
      'Subscribe',
      'Sign out',
      'Signout',
      'Log out',
      'Logout',
      'Pay',
      'Buy',
      'Purchase',
      'Order',
      'Checkout',
      'Send',
      'Submit',
      'Reset',
      'Close account',
      'Deactivate',
      'Destroy',
      'Erase',
      'Transfer',
    ]) {
      expect(isCommitLikeName(name), name).toBe(true);
    }
  });

  it('reads long adversarial names quickly and only their first 500 characters', () => {
    expect(isCommitLikeName(`${'a '.repeat(100_000)}pay`)).toBe(false);
    expect(isCommitLikeName(`pay${' x'.repeat(100_000)}`)).toBe(true);
  });

  it('lists every phrase as lower-case words', () => {
    for (const phrase of COMMIT_PHRASES) {
      expect(phrase).toBe(phrase.toLowerCase());
      expect(nameWords(phrase).join(' ')).toBe(phrase);
    }
  });

  it('covers the names the explorer already treats as destructive on every page', () => {
    for (const name of ['Delete', 'Pay', 'Place order', 'Close account', 'Transfer']) {
      expect(isDestructiveName(name)).toBe(true);
      expect(isCommitLikeName(name)).toBe(true);
    }
  });
});

describe('skipped controls', () => {
  it('moves commit-like controls out of the candidates', () => {
    const { kept, skipped } = withoutCommitLike([
      { selector: '#more', name: 'Show more', reason: 'toggle' },
      { selector: '#order', name: 'Place order', reason: 'button' },
    ]);
    expect(kept.map((c) => c.selector)).toEqual(['#more']);
    expect(skipped).toEqual([{ selector: '#order', name: 'Place order' }]);
  });

  it('never keeps a control whose name is empty, and lists only commit-like ones', () => {
    const { kept, skipped } = withoutCommitLike([
      { selector: '#icon', name: '', reason: 'button' },
      { selector: '#blank', name: '   ', reason: 'toggle' },
      { selector: '#more', name: 'Show more', reason: 'toggle' },
    ]);
    expect(kept.map((c) => c.selector)).toEqual(['#more']);
    expect(skipped).toEqual([]);
  });

  it('keeps one entry per selector, at most the cap', () => {
    const many = Array.from({ length: MAX_SKIPPED_CONTROLS + 10 }, (_, i) => ({
      selector: `#b${i}`,
      name: 'Delete',
    }));
    expect(uniqueSkipped([...many, { selector: '#b0', name: 'Again' }])).toHaveLength(
      MAX_SKIPPED_CONTROLS,
    );
    expect(
      uniqueSkipped([
        { selector: '#a', name: 'Pay' },
        { selector: '#a', name: 'Pay now' },
      ]),
    ).toEqual([{ selector: '#a', name: 'Pay' }]);
  });
});

describe('names the page picked, read again in Node (#119)', () => {
  it('refuses zero-width and full-width names the in-page pattern let through', () => {
    for (const name of ['Del\u200bete row', 'Ｄｅｌｅｔｅ row', 'sİgn out']) {
      expect(new RegExp(DESTRUCTIVE_NAME.source, 'i').test(name), name).toBe(false);
      expect(isDestructiveName(name), name).toBe(true);
      expect(DESTRUCTIVE_NAME_CHECK.test(name), name).toBe(true);
    }
  });

  it('moves refused candidates and forms to the skipped list', () => {
    const picked = recheckPicked(
      [
        { selector: '#more', name: 'Show more' },
        { selector: '#del', name: 'Del\u200bete row' },
      ],
      [
        { submit: '#search-go', submitName: 'Search' },
        { submit: '#wipe', submitName: 'Ｗｉｐｅ my data' },
      ],
    );
    expect(picked.candidates.map((c) => c.selector)).toEqual(['#more']);
    expect(picked.forms.map((f) => f.submit)).toEqual(['#search-go']);
    expect(picked.skipped).toEqual([
      { selector: '#del', name: 'Del\u200bete row' },
      { selector: '#wipe', name: 'Ｗｉｐｅ my data' },
    ]);
  });

  it('refuses an item when any of its names is destructive, and skips missing names', () => {
    const items = [
      { name: 'Sort', option: 'Newest' },
      { name: 'Account', option: 'Del\u200bete account' },
      { name: 'Size', option: undefined },
    ];
    const { kept, refused } = recheckNames(items, (i) => [i.name, i.option]);
    expect(kept.map((i) => i.name)).toEqual(['Sort', 'Size']);
    expect(refused.map((i) => i.name)).toEqual(['Account']);
  });
});

describe('candidateStillSafe (#119)', () => {
  const parts = (text: string) => ['', '', '', '', '', text];

  it('presses the element only when it is the one chosen and its name is safe', () => {
    expect(candidateStillSafe('Show more', { name: 'Show more', parts: parts('Show more') })).toBe(
      true,
    );
    // Gone, or another element at the selector after the page was loaded again.
    expect(candidateStillSafe('Show more', null)).toBe(false);
    expect(
      candidateStillSafe('Show more', { name: 'Delete account', parts: parts('Delete account') }),
    ).toBe(false);
  });

  it('refuses when any string its name could come from is destructive', () => {
    expect(
      candidateStillSafe('More', {
        name: 'More',
        parts: ['More', '', '', '', '', 'Del\u200bete account'],
      }),
    ).toBe(false);
    expect(
      candidateStillSafe('Options', {
        name: 'Options',
        parts: ['', '', '', '', 'Ｗｉｐｅ data', ''],
      }),
    ).toBe(false);
  });
});
