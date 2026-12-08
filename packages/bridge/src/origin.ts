/** Exact match on `chrome-extension://<id>`; no trailing slash, no other scheme. */
export function isAllowedExtensionOrigin(
  origin: string | undefined,
  allowedIds: readonly string[],
): boolean {
  if (origin === undefined) return false;
  return allowedIds.some((id) => origin === `chrome-extension://${id}`);
}

export function isLoopbackHost(host: string): boolean {
  const h = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1') return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return m !== null && m.slice(1).every((octet) => Number(octet) <= 255);
}

export function assertBindable(host: string, env: NodeJS.ProcessEnv = process.env): void {
  if (isLoopbackHost(host) || env['CLEAR_A11Y_CONTAINER'] === '1') return;
  throw new Error(
    `Refusing to bind the bridge to non-loopback host "${host}". Use 127.0.0.1, or set CLEAR_A11Y_CONTAINER=1 inside the container image (and map the port to 127.0.0.1).`,
  );
}
