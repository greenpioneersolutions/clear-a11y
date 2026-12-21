import type { Page, Response } from 'playwright';
import type { DocumentResponse } from './types.js';

/** Longest `Content-Language` value kept. Real values are a few tags; anything longer is junk. */
const MAX_HEADER_CHARS = 200;

/**
 * Pure: the facts kept from a main-document response. `headers` are Playwright's lower-cased
 * response headers; a repeated header arrives joined with ", " (Playwright's `headerValue`).
 */
export function documentResponseFrom(
  url: string,
  status: number,
  headers: Readonly<Record<string, string | undefined>>,
): DocumentResponse {
  const raw = headers['content-language'];
  const contentLanguage = raw?.trim().slice(0, MAX_HEADER_CHARS).trim();
  return { url, status, ...(contentLanguage ? { contentLanguage } : {}) };
}

/** The last main-document response seen per page. */
const responses = new WeakMap<Page, DocumentResponse>();
const tracked = new WeakSet<Page>();

/** True for the response that delivers a document to the page's main frame (not a redirect hop). */
function isMainDocument(page: Page, response: Response): boolean {
  try {
    const status = response.status();
    if (status >= 300 && status < 400) return false;
    const request = response.request();
    return request.isNavigationRequest() && request.frame() === page.mainFrame();
  } catch {
    // Service worker responses have no frame.
    return false;
  }
}

function record(page: Page, response: Response): void {
  responses.set(page, documentResponseFrom(response.url(), response.status(), response.headers()));
}

/**
 * Starts recording the main document's response for `page`: every later navigation of its main
 * frame replaces the record, so the record always describes the document on screen. Idempotent.
 * `gotoAndSettle` calls it; call it yourself for pages loaded another way.
 */
export function trackDocumentResponses(page: Page): void {
  if (tracked.has(page)) return;
  tracked.add(page);
  page.on('response', (response) => {
    if (isMainDocument(page, response)) record(page, response);
  });
}

/** Records `response` as the page's document response now (the result of `page.goto`). */
export function recordDocumentResponse(page: Page, response: Response | null): void {
  if (response && isMainDocument(page, response)) record(page, response);
}

/**
 * The main document's response for `page`, when it was loaded while tracked
 * (`trackDocumentResponses`). Undefined for pages the browser layer didn't see load.
 */
export function documentResponseOf(page: Page): DocumentResponse | undefined {
  return responses.get(page);
}
