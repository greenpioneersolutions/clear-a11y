import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Chrome extension ID from a manifest "key": first 32 hex chars of sha256(DER), mapped 0-f to a-p. */
export function extensionIdFromKey(base64) {
  const hex = createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
}

export function manifestKey() {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  return manifest.key;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(extensionIdFromKey(manifestKey()));
}
