import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AUTH_VALUE, keyId, proof, randomNonce, verifyProof } from './auth.js';

const TOKEN = 'k1Vq3n0Zr2s9W8x7Y6t5U4v3w2X1y0z9A8b7C6d5E4f';
const CLIENT = randomNonce();
const SERVER = randomNonce();

describe('randomNonce', () => {
  it('is 32 random bytes in base64url, fresh each time', () => {
    const a = randomNonce();
    expect(a).toMatch(AUTH_VALUE);
    expect(randomNonce()).not.toBe(a);
  });
});

describe('keyId', () => {
  it('is a labeled SHA-256 of the token, so it names the token without revealing it', async () => {
    const expected = createHash('sha256')
      .update(`clear-a11y key-id v1\n${TOKEN}`)
      .digest('base64url');
    expect(await keyId(TOKEN)).toBe(expected);
    expect(await keyId(TOKEN)).toMatch(AUTH_VALUE);
    expect(await keyId(`${TOKEN}x`)).not.toBe(expected);
  });
});

describe('proof', () => {
  it('is HMAC-SHA-256 keyed by the token over the role and both nonces', async () => {
    const expected = createHmac('sha256', TOKEN)
      .update(`clear-a11y bridge proof v1\n${CLIENT}\n${SERVER}`)
      .digest('base64url');
    expect(await proof(TOKEN, 'bridge', CLIENT, SERVER)).toBe(expected);
  });

  it('verifies its own proof', async () => {
    const value = await proof(TOKEN, 'extension', CLIENT, SERVER);
    expect(await verifyProof(TOKEN, 'extension', CLIENT, SERVER, value)).toBe(true);
  });

  it("rejects one side's proof replayed as the other side's", async () => {
    const bridge = await proof(TOKEN, 'bridge', CLIENT, SERVER);
    expect(await verifyProof(TOKEN, 'extension', CLIENT, SERVER, bridge)).toBe(false);
  });

  it('rejects a proof made for other nonces or another token', async () => {
    const value = await proof(TOKEN, 'bridge', CLIENT, SERVER);
    expect(await verifyProof(TOKEN, 'bridge', randomNonce(), SERVER, value)).toBe(false);
    expect(await verifyProof(TOKEN, 'bridge', CLIENT, randomNonce(), value)).toBe(false);
    expect(await verifyProof(`${TOKEN}x`, 'bridge', CLIENT, SERVER, value)).toBe(false);
  });

  it('rejects malformed proofs without throwing', async () => {
    for (const bad of ['', 'short', '!'.repeat(43), `${'A'.repeat(43)}A`]) {
      expect(await verifyProof(TOKEN, 'bridge', CLIENT, SERVER, bad)).toBe(false);
    }
  });
});
