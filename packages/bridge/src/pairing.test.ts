import { describe, expect, it } from 'vitest';
import { keyId } from './auth.js';
import { CODE_ALPHABET, CODE_TTL_MS, Pairing } from './pairing.js';

const CODE = 'ABCD2345';

describe('Pairing', () => {
  it('generates an 8-character code from the alphabet, displayed as XXXX-XXXX', () => {
    const pairing = new Pairing();
    expect(pairing.displayCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const raw = pairing.displayCode.replace('-', '');
    expect(raw).toHaveLength(8);
    for (const ch of raw) expect(CODE_ALPHABET).toContain(ch);
    expect(CODE_ALPHABET).toHaveLength(31);
  });

  it('accepts lowercase, hyphen and surrounding spaces, and issues a valid token', () => {
    const pairing = new Pairing({ code: CODE });
    const result = pairing.tryPair('  abcd-2345 ');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(pairing.isValidToken(result.token)).toBe(true);
      expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });

  it('is single use', () => {
    const pairing = new Pairing({ code: CODE });
    expect(pairing.tryPair(CODE).ok).toBe(true);
    expect(pairing.tryPair(CODE)).toEqual({ ok: false, reason: 'wrong-code' });
  });

  it('succeeds on the fifth try after four wrong codes', () => {
    const pairing = new Pairing({ code: CODE });
    for (let i = 0; i < 4; i += 1) {
      expect(pairing.tryPair('WRONG234')).toEqual({ ok: false, reason: 'wrong-code' });
    }
    expect(pairing.tryPair(CODE).ok).toBe(true);
  });

  it('locks after five wrong codes and replaces the code', () => {
    const pairing = new Pairing({ code: CODE });
    const before = pairing.displayCode;
    for (let i = 0; i < 4; i += 1) pairing.tryPair('WRONG234');
    expect(pairing.tryPair('WRONG234')).toEqual({ ok: false, reason: 'locked' });
    expect(pairing.displayCode).not.toBe(before);
    expect(pairing.tryPair(CODE).ok).toBe(false);
  });

  it('expires after the TTL and replaces the code', () => {
    let time = 1_000;
    const pairing = new Pairing({ code: CODE, now: () => time });
    const before = pairing.displayCode;
    time += CODE_TTL_MS + 1;
    expect(pairing.tryPair(CODE)).toEqual({ ok: false, reason: 'expired' });
    expect(pairing.displayCode).not.toBe(before);
  });

  it('refreshes an expired code on request, and tells the listeners', () => {
    let time = 1_000;
    const pairing = new Pairing({ code: CODE, now: () => time });
    const shown: string[] = [];
    pairing.onNewCode((code) => shown.push(code));
    expect(pairing.msUntilExpiry()).toBe(CODE_TTL_MS);

    time += CODE_TTL_MS;
    expect(pairing.msUntilExpiry()).toBe(0);
    // Still valid at exactly the TTL, as in tryPair.
    expect(pairing.refreshIfExpired()).toBe(false);
    expect(shown).toEqual([]);

    time += 1;
    expect(pairing.refreshIfExpired()).toBe(true);
    expect(shown).toEqual([pairing.displayCode]);
    expect(pairing.displayCode).not.toBe('ABCD-2345');
    expect(pairing.msUntilExpiry()).toBe(CODE_TTL_MS);
    expect(pairing.refreshIfExpired()).toBe(false);
  });

  it('finds an issued token by its key id, and nothing for an unknown id', async () => {
    const pairing = new Pairing({ code: CODE });
    const result = pairing.tryPair(CODE);
    if (!result.ok) throw new Error('expected pairing to succeed');
    expect(await pairing.findToken(await keyId(result.token))).toBe(result.token);
    expect(await pairing.findToken(await keyId('never-issued'))).toBeUndefined();
  });

  it('rejects an undefined or unknown token', () => {
    const pairing = new Pairing({ code: CODE });
    expect(pairing.isValidToken(undefined)).toBe(false);
    expect(pairing.isValidToken('nope')).toBe(false);
  });

  it('notifies listeners whenever a new code is generated', () => {
    const pairing = new Pairing({ code: CODE });
    const seen: string[] = [];
    pairing.onNewCode((display) => seen.push(display));
    pairing.tryPair(CODE);
    expect(seen).toEqual([pairing.displayCode]);
  });

  it('skips biased bytes (values at or above 248) when sampling', () => {
    const stream = [255, 250, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    const pairing = new Pairing({ random: () => Uint8Array.from(stream) });
    expect(pairing.displayCode).toBe('ABCD-EFGH');
  });
});
