import type { Page, Response } from 'playwright';
import {
  documentResponseFrom,
  documentResponseOf,
  recordDocumentResponse,
  trackDocumentResponses,
} from './document-response.js';
import { createPageContext } from './session.js';

describe('documentResponseFrom', () => {
  it('keeps the Content-Language header, trimmed', () => {
    expect(documentResponseFrom('https://a.test/fr/', 200, { 'content-language': ' fr ' })).toEqual(
      { url: 'https://a.test/fr/', status: 200, contentLanguage: 'fr' },
    );
    expect(
      documentResponseFrom('https://a.test/', 200, { 'content-language': 'de, en' }),
    ).toMatchObject({ contentLanguage: 'de, en' });
  });

  it('leaves contentLanguage out when the header is missing or blank', () => {
    expect(documentResponseFrom('https://a.test/', 404, {})).toEqual({
      url: 'https://a.test/',
      status: 404,
    });
    expect(documentResponseFrom('https://a.test/', 200, { 'content-language': '  ' })).toEqual({
      url: 'https://a.test/',
      status: 200,
    });
  });

  it('caps a very long header', () => {
    const r = documentResponseFrom('https://a.test/', 200, {
      'content-language': `en,${' '.repeat(50_000)}x`,
    });
    expect(r.contentLanguage).toBe('en,');
  });
});

/** A fake page with one main frame that can emit `response` events. */
function fakePage() {
  const mainFrame = {};
  let listener: ((r: Response) => void) | undefined;
  const page = {
    mainFrame: () => mainFrame,
    on: (event: string, fn: (r: Response) => void) => {
      if (event === 'response') listener = fn;
    },
  } as unknown as Page;
  const response = (o: {
    url: string;
    status?: number;
    headers?: Record<string, string>;
    navigation?: boolean;
    frame?: unknown;
  }) =>
    ({
      url: () => o.url,
      status: () => o.status ?? 200,
      headers: () => o.headers ?? {},
      request: () => ({
        isNavigationRequest: () => o.navigation ?? true,
        frame: () => o.frame ?? mainFrame,
      }),
    }) as unknown as Response;
  return { page, response, emit: (r: Response) => listener?.(r) };
}

describe('trackDocumentResponses', () => {
  it('records the main frame’s document, skipping redirects, subresources and iframes', () => {
    const { page, response, emit } = fakePage();
    trackDocumentResponses(page);
    expect(documentResponseOf(page)).toBeUndefined();
    emit(response({ url: 'https://a.test/old', status: 301 }));
    expect(documentResponseOf(page)).toBeUndefined();
    emit(response({ url: 'https://a.test/fr/', headers: { 'content-language': 'fr' } }));
    emit(response({ url: 'https://a.test/app.js', navigation: false }));
    emit(response({ url: 'https://ads.test/', frame: {}, headers: { 'content-language': 'en' } }));
    expect(documentResponseOf(page)).toEqual({
      url: 'https://a.test/fr/',
      status: 200,
      contentLanguage: 'fr',
    });
    // A later navigation replaces the record.
    emit(response({ url: 'https://a.test/de/' }));
    expect(documentResponseOf(page)).toEqual({ url: 'https://a.test/de/', status: 200 });
  });

  it('records the result of page.goto directly', () => {
    const { page, response } = fakePage();
    recordDocumentResponse(page, null);
    expect(documentResponseOf(page)).toBeUndefined();
    recordDocumentResponse(page, response({ url: 'https://a.test/', headers: {} }));
    expect(documentResponseOf(page)).toEqual({ url: 'https://a.test/', status: 200 });
  });

  it('gives createPageContext the recorded response, unless one is passed in', () => {
    const { page, response } = fakePage();
    const base = {
      page,
      url: 'https://a.test/',
      viewport: { name: 'desktop', width: 1280, height: 800 },
      config: {} as unknown as import('@clear-a11y/core').ClearA11yConfig,
    };
    expect(createPageContext(base)).not.toHaveProperty('documentResponse');
    recordDocumentResponse(
      page,
      response({ url: 'https://a.test/', headers: { 'content-language': 'fr' } }),
    );
    expect(createPageContext(base).documentResponse?.contentLanguage).toBe('fr');
    expect(
      createPageContext({ ...base, documentResponse: { url: 'x', status: 200 } }).documentResponse,
    ).toEqual({ url: 'x', status: 200 });
  });
});
