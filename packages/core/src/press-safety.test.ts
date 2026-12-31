import { COMMIT_ONLY_PHRASES, COMMIT_PHRASES, isCommitLikeName } from './flow.js';
import {
  isUnsafeToActivate,
  nameWords,
  NEVER_PRESS_PATTERN,
  NEVER_PRESS_PHRASES,
  phraseMatcher,
  phrasePatternSource,
  wordsHavePhrase,
} from './press-safety.js';

/** Title case, as a page would write it: "close my account" -> "Close My Account". */
const titled = (p: string) =>
  p.replace(/(^| )([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase());

describe('NEVER_PRESS_PHRASES', () => {
  it('lists every phrase once, as lower-case words with one space between', () => {
    expect(new Set(NEVER_PRESS_PHRASES).size).toBe(NEVER_PRESS_PHRASES.length);
    for (const phrase of NEVER_PRESS_PHRASES) {
      expect(phrase, phrase).toMatch(/^[a-z0-9]+( [a-z0-9]+)*$/);
      expect(nameWords(phrase).join(' ')).toBe(phrase);
    }
  });

  it.each(NEVER_PRESS_PHRASES)('refuses "%s" in every spelling a page may use', (phrase) => {
    for (const name of [
      phrase,
      phrase.toUpperCase(),
      titled(phrase),
      phrase.replace(/ /g, '  '),
      phrase.replace(/ /g, '\t'),
      phrase.replace(/ /g, '-'),
      phrase.replace(/ /g, ' - '),
      `${titled(phrase)} now`,
      `Yes, ${phrase}`,
      `${phrase}: The Accessible Web`,
    ]) {
      expect(isUnsafeToActivate(name), name).toBe(true);
      expect(new RegExp(NEVER_PRESS_PATTERN.source, 'i').test(name), name).toBe(true);
    }
  });

  it('is in the flow list too: a flow page never presses what no page presses', () => {
    for (const phrase of NEVER_PRESS_PHRASES) {
      expect(COMMIT_PHRASES, phrase).toContain(phrase);
      expect(isCommitLikeName(phrase), phrase).toBe(true);
    }
    for (const phrase of COMMIT_ONLY_PHRASES) expect(COMMIT_PHRASES).toContain(phrase);
    expect(new Set(COMMIT_PHRASES).size).toBe(COMMIT_PHRASES.length);
  });

  it('keeps every word the flow list had before it was built from this one (ADR 0035)', () => {
    // COMMIT_PHRASES as it was listed by hand before #119.
    for (const phrase of [
      'pay',
      'make payment',
      'buy',
      'purchase',
      'checkout',
      'check out',
      'order',
      'send',
      'submit',
      'confirm',
      'reserve',
      'book',
      'transfer',
      'donate',
      'subscribe',
      'unsubscribe',
      'delete',
      'remove',
      'discard',
      'clear',
      'cancel',
      'reset',
      'erase',
      'wipe',
      'destroy',
      'deactivate',
      'close account',
      'close my account',
      'log out',
      'logout',
      'sign out',
      'signout',
    ]) {
      expect(COMMIT_PHRASES, phrase).toContain(phrase);
    }
  });
});

describe('isUnsafeToActivate', () => {
  it('refuses the names the engines refused before the lists were joined', () => {
    for (const name of [
      // engine-states' explorer
      'Delete account',
      'Remove item',
      'Log out',
      'Sign out',
      'Logout',
      'Log-out',
      'Sign - out',
      'log\tout',
      'Buy now',
      'Pay 64 EUR',
      'Checkout',
      'Unsubscribe',
      'Cancel my subscription',
      'Close my account',
      'Close account',
      'Wipe my data',
      'WIPE ALL DATA',
      'Clear history',
      'Clear all messages',
      'Clear my data',
      'Place order',
      'Transfer funds',
      'Send money',
      'Donate',
      'Reset',
      // engine-at's probes
      'Remove Waxed cotton jacket from basket',
      'Delete draft',
      'Log out of your account',
      'Discard changes',
      // engine-visual's motion fallback
      'Deactivate',
      'Erase',
      // ids and names with other separators
      'close_account_button',
      'Pl\u200bace or\u200bder now',
      'de\u00adlete',
    ]) {
      expect(isUnsafeToActivate(name), name).toBe(true);
    }
  });

  it('keeps the names engines press today: near misses stay pressable', () => {
    for (const name of [
      // engine-states (pure.test.ts)
      'Open settings',
      'Menu',
      'Show plan details',
      'Save preferences',
      'Payment options help',
      'Wiped towels',
      'Clear filters',
      'Close',
      // engine-widgets (safety.test.ts)
      'Add to wishlist',
      'Notify me',
      'Continue',
      'Show more',
      'Dark mode',
      // engine-at (safe-controls.test.ts)
      'Search products',
      'Filter by colour: Blue',
      'Sort by',
      'Quantity',
      'Load more',
      'Payment history filter',
      'Bordered layout',
      'Wiped clean towels',
      'Closet accounts',
      'Save draft',
      'Add to cart',
      'Apply coupon',
      'Copy share link',
      'Renew my loans',
      'Hold my place in the queue',
      'Delivery options',
      'Play episode',
      // engine-keyboard (behavior-overlay.test.ts)
      'Services',
      // the flow list's near misses (flow-skip.test.ts)
      'Payment details',
      'Removed items',
      'Buyer protection',
      'Ordering help',
      'Sign in',
      'Your account',
      'Orders',
      'Booking history',
      // words that are only refused with what they clear or cancel
      'Cancel',
      'Clear',
      'Clear search',
      'Subscribe',
      'Order summary',
      'Send feedback',
      '',
    ]) {
      expect(isUnsafeToActivate(name), name).toBe(false);
    }
  });

  it('reads the whole name, not just its start', () => {
    expect(isUnsafeToActivate(`${'x '.repeat(50_000)}close my account`)).toBe(true);
    expect(isUnsafeToActivate(`${'a '.repeat(100_000)}pay`)).toBe(true);
  });

  it('reads long adversarial names in linear time', () => {
    expect(isUnsafeToActivate(`${'close my '.repeat(50_000)}accoun`)).toBe(false);
    expect(isUnsafeToActivate(`${'close my '.repeat(50_000)}account`)).toBe(true);
    expect(isUnsafeToActivate(`close${' my'.repeat(50_000)} accoun`)).toBe(false);
    expect(isUnsafeToActivate(`clear${' all'.repeat(50_000)} histor`)).toBe(false);
    expect(isUnsafeToActivate(`${'w'.repeat(100_000)}ipe`)).toBe(false);
    expect(isUnsafeToActivate(`log${'\t'.repeat(100_000)}x`)).toBe(false);
    expect(isUnsafeToActivate(`sign${' -'.repeat(100_000)}x`)).toBe(false);
    expect(isUnsafeToActivate(`${'cancel '.repeat(50_000)}x`)).toBe(false);
    expect(NEVER_PRESS_PATTERN.test(`${'clear my '.repeat(50_000)}dat`)).toBe(false);
  });

  it('covers the destructive lists engine-states, engine-widgets and engine-keyboard kept before #119', () => {
    // Their old patterns, word for word: whatever they matched, the shared list matches too.
    const before = [
      /\b(delete|remove|erase|wipe|destroy|deactivate|close\s+(my\s+)?account|clear\s+(my\s+|all\s+)?(history|data|messages|account)|log(?:\s+|\s*-\s*)?out|sign(?:\s+|\s*-\s*)?out|buy|pay|purchase|checkout|check\s+out|place\s+order|order\s+now|subscribe\s+now|unsubscribe|cancel\s+(my\s+)?(account|subscription|order|membership)|reset|transfer|send\s+money|donate)\b/i,
      /\b(delete|remove|erase|destroy|deactivate|close account|log ?-? ?out|sign ?-? ?out|buy|pay|purchase|checkout|check out|place order|order now|subscribe now|unsubscribe|cancel (my )?(account|subscription|order|membership)|reset|transfer|send money|donate)\b/i,
    ];
    const names = [
      ...NEVER_PRESS_PHRASES,
      'log-out',
      'sign -out',
      'cancel my membership',
      'clear all account',
      'Pay\u00e9',
      'Please delete\u00e9',
    ];
    for (const re of before) {
      for (const name of names) {
        if (re.test(name)) expect(isUnsafeToActivate(name), name).toBe(true);
      }
    }
  });
});

describe('folding and separators (#119 security review)', () => {
  it('folds full-width letters and the Turkish dotted capital I for press safety', () => {
    for (const name of [
      'Ｄｅｌｅｔｅ',
      'Ｌｏｇ ｏｕｔ',
      'sİgn out',
      'SİGN OUT',
      'Ｃｌｏｓｅ ｍｙ ａｃｃｏｕｎｔ',
    ]) {
      expect(isUnsafeToActivate(name), name).toBe(true);
    }
    expect(isUnsafeToActivate('Ｃｌｅａｒ ｆｉｌｔｅｒｓ')).toBe(false);
  });

  it('drops every default-ignorable character before reading words', () => {
    for (const name of [
      'De\u2063lete account',
      'De\u034flete account',
      'De\u180elete account',
      'De\ufe0flete account',
      'De\u{e0041}lete account',
      'Sign\u2064 out',
    ]) {
      expect(isUnsafeToActivate(name), name).toBe(true);
    }
    expect(isUnsafeToActivate('Show\u2063 more')).toBe(false);
  });

  it('leaves the flow list reader as ADR 0035 fixes it: NFC, no compatibility folding', () => {
    expect(nameWords('Ｄｅｌｅｔｅ')).toEqual(['ｄｅｌｅｔｅ']);
    expect(isCommitLikeName('Ｄｅｌｅｔｅ')).toBe(false);
  });

  it('reads non-breaking spaces and underscores as word breaks in the in-page pattern alone', () => {
    const inPage = new RegExp(NEVER_PRESS_PATTERN.source, 'i');
    for (const name of [
      'Log\u00a0out',
      'Close\u00a0my\u00a0account',
      'log_out',
      'close_my_account',
      'delete_btn',
      '_delete_',
      'Clear\u00a0all\u00a0history',
    ]) {
      expect(inPage.test(name), name).toBe(true);
    }
    for (const name of ['Payment\u00a0options', 'removed_items', 'Close\u00a0menu'])
      expect(inPage.test(name), name).toBe(false);
  });

  it('needs the word reader for names split by zero-width characters', () => {
    // The pattern alone lets these through, so code that picks in the page reads them again.
    for (const name of ['Del\u200bete', 'Pa\u00ady now', 'Log o\u2060ut']) {
      expect(NEVER_PRESS_PATTERN.test(name), name).toBe(false);
      expect(isUnsafeToActivate(name), name).toBe(true);
    }
  });
});

describe('phraseMatcher', () => {
  it('adds an engine’s own words on top of the shared list, never in place of it', () => {
    const at = phraseMatcher([...NEVER_PRESS_PHRASES, 'send', 'submit']);
    expect(at.test('Send message')).toBe(true);
    expect(at.test('Submit')).toBe(true);
    expect(at.test('Delete account')).toBe(true);
    expect(at.test('Add to cart')).toBe(false);
    expect(new RegExp(at.pattern.source, 'i').test('Send')).toBe(true);
  });

  it('builds a pattern only from words of letters and digits', () => {
    expect(() => phrasePatternSource(['pay.*'])).toThrow();
    expect(phrasePatternSource(['log out'])).toBe('(?<![a-z0-9])(?:log[^a-z0-9]+out)(?![a-z0-9])');
  });

  it('finds a phrase among words only as consecutive whole words', () => {
    expect(wordsHavePhrase(['place', 'your', 'order'], ['place order'])).toBe(false);
    expect(wordsHavePhrase(['please', 'place', 'order'], ['place order'])).toBe(true);
    expect(wordsHavePhrase(['place'], ['place order'])).toBe(false);
    expect(wordsHavePhrase([], ['pay'])).toBe(false);
  });
});
