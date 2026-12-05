import { vetTarget, type BrowserSession, type EgressOptions } from '@clear-a11y/browser';

/**
 * After a navigation (and its redirects), the page must be on an allowed target. A page the
 * egress guard refused shows Chromium's error page or the guard's 403, and is not analyzed.
 */
export async function assertLandedOnTarget(
  finalUrl: string,
  egress: EgressOptions,
  session?: Pick<BrowserSession, 'egress'>,
  since = '',
): Promise<void> {
  const check = await vetTarget(finalUrl, egress);
  if (check.ok) return;
  const last = session?.egress?.blocked.filter((b) => b.at >= since).at(-1);
  throw new Error(
    last
      ? `navigation blocked by the egress guard: ${last.reason}`
      : `navigation ended outside the allowed targets: ${finalUrl.slice(0, 200)} ${check.reason}`,
  );
}
