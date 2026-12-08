// Browser-safe: Web Crypto only (globalThis.crypto in Node and in the extension's service worker).
// The bridge and the extension both use these, so the two sides cannot drift apart.

/**
 * Reconnect challenge-response (ADR 0027, rule 3). After pairing, the session token never crosses the
 * socket again. On each hello the extension sends a key id and a nonce; the bridge proves it holds the
 * token before the extension proves the same, so a program squatting on the port learns nothing it can
 * use and cannot pass as the bridge.
 *
 *   extension -> hello { auth: { keyId, nonce: clientNonce } }
 *   bridge    -> challenge { nonce: serverNonce, proof: HMAC(token, bridge label, clientNonce, serverNonce) }
 *   extension checks the proof, then
 *   extension -> auth { proof: HMAC(token, extension label, clientNonce, serverNonce) }
 *   bridge    -> ready
 */

/** Bytes in a nonce; each side picks a fresh one per hello. */
export const NONCE_BYTES = 32;
/** base64url of 32 bytes: a nonce, a key id (SHA-256) or a proof (HMAC-SHA-256). */
export const AUTH_VALUE = /^[A-Za-z0-9_-]{43}$/;

export type ProofRole = 'bridge' | 'extension';

const encoder = new TextEncoder();
const KEY_ID_LABEL = 'clear-a11y key-id v1';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (!AUTH_VALUE.test(text)) return undefined;
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/') + '=';
  try {
    return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

/** A fresh random nonce, base64url. */
export function randomNonce(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)));
}

/** Names a token without revealing it: base64url SHA-256 over a label and the token. */
export async function keyId(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${KEY_ID_LABEL}\n${token}`));
  return toBase64Url(new Uint8Array(digest));
}

/** The role label keeps a proof from one side being replayed as the other side's. */
function proofInput(
  role: ProofRole,
  clientNonce: string,
  serverNonce: string,
): Uint8Array<ArrayBuffer> {
  return encoder.encode(`clear-a11y ${role} proof v1\n${clientNonce}\n${serverNonce}`);
}

// The return type is inferred: CryptoKey is a DOM type here, but only a value in Node's typings.
function hmacKey(token: string, usage: 'sign' | 'verify') {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(token),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

/** HMAC-SHA-256 with the token as key, over the role label and both nonces; base64url. */
export async function proof(
  token: string,
  role: ProofRole,
  clientNonce: string,
  serverNonce: string,
): Promise<string> {
  const key = await hmacKey(token, 'sign');
  const mac = await crypto.subtle.sign('HMAC', key, proofInput(role, clientNonce, serverNonce));
  return toBase64Url(new Uint8Array(mac));
}

/** Checks a proof in constant time (Web Crypto's HMAC verify). False for anything malformed. */
export async function verifyProof(
  token: string,
  role: ProofRole,
  clientNonce: string,
  serverNonce: string,
  given: string,
): Promise<boolean> {
  const mac = fromBase64Url(given);
  if (!mac) return false;
  const key = await hmacKey(token, 'verify');
  return crypto.subtle.verify('HMAC', key, mac, proofInput(role, clientNonce, serverNonce));
}
