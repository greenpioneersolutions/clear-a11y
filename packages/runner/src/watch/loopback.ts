import { isIP } from 'node:net';

const LOOPBACK_NAMES = new Set(['localhost', 'ip6-localhost', 'ip6-loopback']);

/** True for `localhost` (and `*.localhost`), 127.0.0.0/8 and ::1 (also IPv4-mapped). */
export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (LOOPBACK_NAMES.has(h) || h.endsWith('.localhost')) return true;
  if (isIP(h) === 4) return h.startsWith('127.');
  if (isIP(h) === 6) {
    if (h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
    if (mapped) return (mapped[1] as string).startsWith('127.');
    return /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(h);
  }
  return false;
}

/** Thrown for a watch target that is not on this machine. */
export class WatchTargetError extends Error {
  override readonly name = 'WatchTargetError';
}

/**
 * Validates the base URL watch mode scans: absolute http(s) on a loopback host, no credentials.
 * Returns the normalized URL. Watch mode scans a developer's own dev server, never a remote site.
 */
export function assertLoopbackUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new WatchTargetError(
      `"${value}" is not an absolute URL; pass the dev server address, e.g. http://localhost:3000/.`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new WatchTargetError(`Watch mode scans http(s) URLs only; got "${url.protocol}".`);
  if (url.username || url.password)
    throw new WatchTargetError('The watch URL must not contain credentials.');
  if (!isLoopbackHost(url.hostname))
    throw new WatchTargetError(
      `Watch mode only scans a dev server on this machine (localhost, 127.0.0.1 or ::1); ${url.host} is not. Use \`clear-a11y scan\` for other sites.`,
    );
  return url.href;
}
