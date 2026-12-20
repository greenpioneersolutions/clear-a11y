import { describe, expect, it } from 'vitest';
import { actionLeftPage } from './left-page.js';

const before = { href: 'http://127.0.0.1:4173/report.html#findings' };

describe('actionLeftPage', () => {
  it('stays on the page when the document and address are the same', () => {
    expect(actionLeftPage(before, { href: before.href, sameDocument: true })).toBe(false);
  });

  it('leaves the page when the click handler changes the route in place', () => {
    expect(
      actionLeftPage(before, {
        href: 'http://127.0.0.1:4173/report.html#findings/page',
        sameDocument: true,
      }),
    ).toBe(true);
  });

  it('leaves the page when a new document replaced it', () => {
    expect(actionLeftPage(before, { href: before.href, sameDocument: false })).toBe(true);
  });

  it('leaves the page when it cannot be read', () => {
    expect(actionLeftPage(before, null)).toBe(true);
  });
});
