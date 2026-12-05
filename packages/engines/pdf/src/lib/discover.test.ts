import { isPdfCandidate, selectPdfUrls } from './discover.js';

const page = 'https://example.org/docs/index.html';

describe('isPdfCandidate', () => {
  it('accepts .pdf paths (any case, with a query or fragment) and PDF type attributes', () => {
    expect(isPdfCandidate({ url: 'https://example.org/a.pdf' })).toBe(true);
    expect(isPdfCandidate({ url: 'https://example.org/A.PDF?v=2#page=3' })).toBe(true);
    expect(
      isPdfCandidate({ url: 'https://example.org/download?id=7', type: 'application/pdf' }),
    ).toBe(true);
    expect(isPdfCandidate({ url: 'https://example.org/pdf-guide.html' })).toBe(false);
    expect(isPdfCandidate({ url: 'not a url' })).toBe(false);
  });
});

describe('selectPdfUrls', () => {
  const candidates = [
    { url: 'https://example.org/docs/a.pdf' },
    { url: 'https://example.org/docs/a.pdf#page=2' },
    { url: 'https://example.org/docs/b.pdf?lang=en' },
    { url: 'https://cdn.example.net/c.pdf' },
    { url: 'mailto:someone@example.org?subject=a.pdf' },
    { url: 'https://example.org/page.html' },
  ];

  it('keeps same-origin PDFs once each, without the fragment', () => {
    expect(selectPdfUrls(candidates, page, { sameOrigin: true, max: 10 })).toEqual([
      'https://example.org/docs/a.pdf',
      'https://example.org/docs/b.pdf?lang=en',
    ]);
  });

  it('includes other origins only when allowed', () => {
    expect(selectPdfUrls(candidates, page, { sameOrigin: false, max: 10 })).toContain(
      'https://cdn.example.net/c.pdf',
    );
  });

  it('stops at max', () => {
    expect(selectPdfUrls(candidates, page, { sameOrigin: false, max: 1 })).toEqual([
      'https://example.org/docs/a.pdf',
    ]);
  });
});
