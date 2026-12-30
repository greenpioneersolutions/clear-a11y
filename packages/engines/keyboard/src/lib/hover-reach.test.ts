import { pressBlockedOnFlow } from './hover-reach.js';

describe('pressBlockedOnFlow (ADR 0035, Amendments 1 and 2)', () => {
  it('blocks Enter and Space on a commit-like entry point only on a flow page', () => {
    expect(pressBlockedOnFlow(true, 'Submit')).toBe(true);
    expect(pressBlockedOnFlow(true, 'Confirm booking')).toBe(true);
    expect(pressBlockedOnFlow(undefined, 'Submit')).toBe(false);
    expect(pressBlockedOnFlow(false, 'Confirm booking')).toBe(false);
    expect(pressBlockedOnFlow(true, 'Services')).toBe(false);
    // A name that can't be read can't be judged: not pressed either.
    expect(pressBlockedOnFlow(true, '')).toBe(true);
    expect(pressBlockedOnFlow(true, '  ')).toBe(true);
    expect(pressBlockedOnFlow(false, '')).toBe(false);
  });

  it('leaves names already left alone as unsafe to the unsafe rule', () => {
    // "Delete" and "Place order" are destructive: keysToTry already drops Enter and Space for them.
    expect(pressBlockedOnFlow(true, 'Delete account')).toBe(false);
    expect(pressBlockedOnFlow(true, 'Place order')).toBe(false);
  });

  it('stays fast on a long name', () => {
    expect(pressBlockedOnFlow(true, `${'a '.repeat(50_000)}x`)).toBe(false);
  });
});
