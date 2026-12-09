import type { BrowserInfo } from '@clear-a11y/bridge/protocol';

// The browser the extension runs in, for the hello: the bridge's relay answers Playwright's
// Browser.getVersion with it instead of a placeholder.

interface Brand {
  brand: string;
  version: string;
}

/** The parts of navigator the extension reads (User-Agent Client Hints are not in TypeScript's DOM lib). */
export interface NavigatorLike {
  userAgent: string;
  userAgentData?: {
    getHighEntropyValues(hints: string[]): Promise<{ fullVersionList?: Brand[] }>;
  };
}

const VERSION = /^[0-9]+(\.[0-9]+)*$/;

/**
 * "Chrome/<version>", the way Chrome's own Browser.getVersion names itself. Takes the full version
 * from the Client Hints brand list (Google Chrome, else Chromium, which Edge, Brave and others also
 * list), else the reduced version in the user agent ("Chrome/131.0.0.0").
 */
export function chromeProduct(brands: Brand[] | undefined, userAgent: string): string | undefined {
  for (const name of ['Google Chrome', 'Chromium']) {
    const version = brands?.find((b) => b.brand === name)?.version;
    if (version !== undefined && VERSION.test(version)) return `Chrome/${version}`;
  }
  const fromAgent = /Chrome\/([0-9.]+)/.exec(userAgent)?.[1];
  return fromAgent !== undefined && VERSION.test(fromAgent) ? `Chrome/${fromAgent}` : undefined;
}

/** This browser's product and user agent, or undefined when it can't tell (the hello leaves it out). */
export async function browserInfo(nav: NavigatorLike): Promise<BrowserInfo | undefined> {
  let brands: Brand[] | undefined;
  try {
    brands = (await nav.userAgentData?.getHighEntropyValues(['fullVersionList']))?.fullVersionList;
  } catch {
    brands = undefined;
  }
  const product = chromeProduct(brands, nav.userAgent);
  if (product === undefined || product.length > 64) return undefined;
  return { product, userAgent: nav.userAgent.slice(0, 512) };
}
