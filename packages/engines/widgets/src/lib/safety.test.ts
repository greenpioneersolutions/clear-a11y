import { isDestructiveName } from './safety.js';

describe('isDestructiveName', () => {
  it('flags names that change data or spend money', () => {
    for (const name of ['Delete account', 'Remove item', 'Log out', 'Buy now', 'Place order'])
      expect(isDestructiveName(name), name).toBe(true);
  });

  it('lets ordinary control names through', () => {
    for (const name of ['Add to wishlist', 'Notify me', 'Continue', 'Show more', 'Dark mode'])
      expect(isDestructiveName(name), name).toBe(false);
  });

  it('stays fast on a long adversarial name', () => {
    const start = Date.now();
    expect(isDestructiveName(`${'log '.repeat(50_000)}x`)).toBe(false);
    expect(isDestructiveName(`cancel ${' '.repeat(100_000)}`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
