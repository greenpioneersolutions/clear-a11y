/**
 * Chrome blocks extensions from scripting its own pages (`chrome://`, the Web Store) and, by default,
 * `file:` URLs. Only http(s) pages outside the Web Store can be checked. The panel and the service
 * worker both use this, so the Scan button and the scan agree.
 */
export function isScannableUrl(url: string | undefined): url is string {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.hostname === 'chromewebstore.google.com') return false;
  if (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore'))
    return false;
  return true;
}

/** The host-permission pattern for a page's origin, for chrome.permissions. */
export function originPattern(url: string): string {
  return `${new URL(url).origin}/*`;
}
