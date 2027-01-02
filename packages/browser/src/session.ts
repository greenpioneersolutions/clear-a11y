import type { ClearA11yConfig, Viewport } from '@clear-a11y/core';
import { timedRestore } from './restore-wait.js';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Page,
} from 'playwright';
import { nullArtifactSink } from './artifacts.js';
import {
  documentResponseOf,
  recordDocumentResponse,
  trackDocumentResponses,
} from './document-response.js';
import { startEgressGuard, type EgressGuard, type EgressOptions } from './egress/guard.js';
import { guardHelpers } from './guard-helpers.js';
import { silentLogger } from './logger.js';
import type {
  ArtifactSink,
  DocumentResponse,
  Logger,
  Observation,
  PageContext,
  PassInput,
  ScreenshotMasking,
  StateMeta,
} from './types.js';

/** Common viewports. `reflow` is the WCAG 1.4.10 width (320 CSS px). */
export const VIEWPORTS = {
  desktop: { name: 'desktop', width: 1280, height: 800 },
  mobile: { name: 'mobile', width: 375, height: 812 },
  reflow: { name: 'reflow', width: 320, height: 256 },
} as const satisfies Record<string, Viewport>;

export interface LaunchOptions {
  headless?: boolean;
  /** Playwright storage state file for authenticated scans. */
  storageState?: string;
  /** Use a specific Chromium build instead of Playwright's managed one (e.g. a browser the user located). */
  executablePath?: string;
  /**
   * Send every browser request through an egress guard (see `startEgressGuard`): each request,
   * redirect hop, frame and socket must go to a listed origin or a public address. For servers
   * that scan on behalf of others; local CLI scans don't need it.
   */
  egress?: EgressOptions;
}

export interface OpenedPage {
  page: Page;
  context: BrowserContext;
  close(): Promise<void>;
}

export interface BrowserSession {
  browser: Browser;
  /**
   * Opens a fresh, isolated page at the given viewport (new context: no shared cookies or focus).
   * `signedOut` starts it without the session's storage state (a flow's `startSignedOut`).
   * `blockServiceWorkers` blocks service workers (replays of a flow step, whose request guard
   * would not see their requests).
   */
  newPage(
    viewport: Viewport,
    options?: { signedOut?: boolean; blockServiceWorkers?: boolean },
  ): Promise<OpenedPage>;
  /** Present when launched with `egress`: the guard's refused requests. */
  egress?: Pick<EgressGuard, 'blocked'>;
  close(): Promise<void>;
}

export async function launchBrowser(options: LaunchOptions = {}): Promise<BrowserSession> {
  const guard = options.egress ? await startEgressGuard(options.egress) : undefined;
  let browser: Browser;
  try {
    browser = await chromium.launch({
      headless: options.headless ?? true,
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
      ...(guard
        ? {
            // `<-loopback>` removes Chromium's built-in proxy bypass for localhost, so loopback
            // requests are checked too. WebRTC may not send UDP around the proxy.
            proxy: { server: guard.url, bypass: '<-loopback>' },
            args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
          }
        : {}),
    });
  } catch (err) {
    await guard?.close();
    throw err;
  }
  return {
    browser,
    ...(guard ? { egress: guard } : {}),
    async newPage(viewport, pageOptions) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        ...(options.storageState && !pageOptions?.signedOut
          ? { storageState: options.storageState }
          : {}),
        reducedMotion: 'reduce',
        // Route guards don't see a service worker's requests: replays of a flow step block them.
        ...(pageOptions?.blockServiceWorkers ? { serviceWorkers: 'block' as const } : {}),
        // Engines inject helpers and axe-core; sites with a strict CSP would otherwise block them.
        bypassCSP: true,
        locale: 'en-US',
      });
      // The page helpers go in before any page script, locked, in every document (#529).
      await guardHelpers(context);
      const page = await context.newPage();
      return { page, context, close: () => context.close() };
    },
    async close() {
      await browser.close();
      await guard?.close();
    },
  };
}

/** Loads `url` and waits until the page is settled enough to analyze. */
/**
 * True when navigating from `current` to `next` stays in the same document (only the fragment
 * differs or nothing does). Browsers then don't reload, so leftover page state would survive.
 */
export function isSameDocument(current: string, next: string): boolean {
  if (!current || current === 'about:blank') return false;
  try {
    const a = new URL(current);
    const b = new URL(next);
    a.hash = '';
    b.hash = '';
    return a.href === b.href;
  } catch {
    return false;
  }
}

/** How many times `retryInterruptedNavigation` tries a navigation in all. */
export const NAVIGATION_ATTEMPTS = 3;

/**
 * True for Playwright's error when a `goto` lost to another navigation that committed first,
 * typically the page's own (a script that navigates after a control changed, a timer, a
 * meta refresh): `Navigation to "…" is interrupted by another navigation to "…"`.
 */
export function isInterruptedNavigation(error: unknown): boolean {
  return error instanceof Error && error.message.includes('is interrupted by another navigation');
}

/**
 * Runs `navigate` (one or more `goto` calls) and, when the page's own navigation interrupted it,
 * waits for that navigation's document to load (at most 5 seconds) and runs it again, up to
 * `attempts` times in all. Any other error, or the last interruption, is thrown. For resets
 * after a probe changed a control: the change may have started a navigation that commits while
 * the reset's `goto` is in flight.
 */
export async function retryInterruptedNavigation<T>(
  page: Pick<Page, 'waitForLoadState'>,
  timeoutMs: number,
  navigate: () => Promise<T>,
  attempts = NAVIGATION_ATTEMPTS,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await navigate();
    } catch (error) {
      if (attempt >= attempts || !isInterruptedNavigation(error)) throw error;
      // The other navigation has committed (that is when Playwright reports the interruption);
      // let its document load so the next attempt doesn't collide with it again.
      await page
        .waitForLoadState('load', { timeout: Math.min(timeoutMs, 5_000) })
        .catch(() => undefined);
    }
  }
}

/**
 * Loads `url` as a fresh document (a real reload even for hash URLs) and waits until it settles.
 * Records the main document's response for `ctx.documentResponse` (`documentResponseOf`).
 */
export async function gotoAndSettle(page: Page, url: string, timeoutMs = 30_000): Promise<void> {
  trackDocumentResponses(page);
  const response = await retryInterruptedNavigation(page, timeoutMs, async () => {
    // Checked on every attempt: a page navigation that interrupted the last one may have left
    // the page at another address, so the step through about:blank isn't needed any more.
    if (isSameDocument(page.url(), url)) {
      await page.goto('about:blank', { timeout: timeoutMs });
    }
    return page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  });
  recordDocumentResponse(page, response);
  await page
    .waitForLoadState('networkidle', { timeout: Math.min(timeoutMs, 5_000) })
    .catch(() => undefined);
}

export function createPageContext(input: {
  page: Page;
  url: string;
  viewport: Viewport;
  config: ClearA11yConfig;
  state?: string;
  stateMeta?: StateMeta;
  artifacts?: ArtifactSink;
  /** Masking for evidence screenshots on a flow step (`PageContext.screenshotMasking`). */
  screenshotMasking?: ScreenshotMasking;
  log?: Logger;
  recordPass?: (pass: PassInput) => void;
  reportIncomplete?: PageContext['reportIncomplete'];
  recordObservation?: (observation: Observation) => void;
  observations?: () => readonly Observation[];
  /** Defaults to the response recorded for `page` when it was loaded (`documentResponseOf`). */
  documentResponse?: DocumentResponse;
  /** The page was reached by replaying a recorded flow (`PageContext.flowStep`). */
  flowStep?: boolean;
  /** A fresh copy of a flow step (`PageContext.restore`). */
  restore?: PageContext['restore'];
}): PageContext {
  const documentResponse = input.documentResponse ?? documentResponseOf(input.page);
  return {
    page: input.page,
    url: input.url,
    viewport: input.viewport,
    config: input.config,
    ...(documentResponse ? { documentResponse } : {}),
    state: input.state ?? 'default',
    ...(input.stateMeta ? { stateMeta: input.stateMeta } : {}),
    artifacts: input.artifacts ?? nullArtifactSink,
    ...(input.screenshotMasking ? { screenshotMasking: input.screenshotMasking } : {}),
    log: input.log ?? silentLogger,
    ...(input.recordPass ? { recordPass: input.recordPass } : {}),
    ...(input.reportIncomplete ? { reportIncomplete: input.reportIncomplete } : {}),
    ...(input.recordObservation ? { recordObservation: input.recordObservation } : {}),
    ...(input.observations ? { observations: input.observations } : {}),
    ...(input.flowStep ? { flowStep: true } : {}),
    ...(input.restore ? { restore: timedRestore(input.restore) } : {}),
  };
}

/**
 * Brings the page view back as it loaded, for a check that needs a clean page, and returns the page
 * to go on with. On an ordinary page it loads `url` (default `ctx.url`) again on `ctx.page` and
 * returns `ctx.page`. On a recorded flow's step (`ctx.flowStep`, ADR 0035) loading the address
 * again doesn't bring the step back, so it asks `ctx.restore` for a fresh replay of the step (which
 * also becomes `ctx.page`) and never loads `url`. Undefined there when no copy is left: the caller
 * skips the work and reports it with `ctx.reportIncomplete`.
 */
export async function reloadPageView(
  ctx: Pick<PageContext, 'page' | 'url' | 'config' | 'flowStep' | 'restore'>,
  url: string = ctx.url,
): Promise<Page | undefined> {
  if (ctx.flowStep) return ctx.restore ? ctx.restore() : undefined;
  await gotoAndSettle(ctx.page, url, ctx.config.timeoutMs);
  return ctx.page;
}

/** Chrome DevTools Protocol session for the page (accessibility tree, input emulation). */
export function getCdpSession(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}
