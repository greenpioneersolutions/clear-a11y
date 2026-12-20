import { isSameDocument, type Page } from '@clear-a11y/browser';

/**
 * The route handler the probes that press or click controls install while they work: requests
 * other than GET and HEAD are aborted, and navigations of the main frame to another document are
 * answered with an empty `204`, so the page stays where it is. `onNavigation` is called for each
 * navigation it stopped, so a probe can count it as something the action did.
 */
export function pressGuard(
  page: Page,
  base: string,
  onNavigation?: () => void,
): Parameters<Page['route']>[1] {
  return async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      await route.abort('blockedbyclient').catch(() => undefined);
      return;
    }
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    if (req.isNavigationRequest() && mainFrame && !isSameDocument(req.url(), base)) {
      onNavigation?.();
      await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
      return;
    }
    await route.fallback().catch(() => undefined);
  };
}
