import type { Finding } from '@clear-a11y/core';

// The contract between solo.js (installed in the page's ISOLATED world) and the service worker.

/** What the service worker passes to the in-page scan. */
export interface SoloPage {
  url: string;
  state?: string;
  viewport?: string;
}

export interface SoloApi {
  scan(page: SoloPage): Promise<Finding[]>;
}

/** `globalThis` in the ISOLATED world after solo.js ran. */
export type SoloGlobal = typeof globalThis & { __clearA11ySolo?: SoloApi };
