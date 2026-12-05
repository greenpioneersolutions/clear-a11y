/** A link or embed on the page that may point at a PDF. */
export interface PdfCandidate {
  /** The resolved URL (`a.href`, `embed.src`, `object.data`). */
  url: string;
  /** The `type` attribute, when the page gives one (e.g. "application/pdf"). */
  type?: string;
}

/**
 * Runs in the page: every link, area, embed, object and iframe URL. Self-contained, because
 * Playwright serializes it into the page.
 */
export function collectPdfCandidates(): PdfCandidate[] {
  const out: PdfCandidate[] = [];
  const push = (url: string | null | undefined, type?: string | null) => {
    if (url) out.push(type ? { url, type } : { url });
  };
  for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href], area[href]')))
    push(a.href, a.getAttribute('type'));
  for (const e of Array.from(document.querySelectorAll<HTMLEmbedElement>('embed[src]')))
    push(e.src, e.getAttribute('type'));
  for (const o of Array.from(document.querySelectorAll<HTMLObjectElement>('object[data]')))
    push(o.data, o.getAttribute('type'));
  for (const f of Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[src]')))
    push(f.src);
  return out;
}

export interface SelectOptions {
  /** Only PDFs on the page's own origin. */
  sameOrigin: boolean;
  /** At most this many. */
  max: number;
}

const PDF_PATH = /\.pdf$/i;

/** Whether a candidate is a PDF: a `.pdf` path or a PDF `type` attribute. */
export function isPdfCandidate(candidate: PdfCandidate): boolean {
  if (/application\/pdf/i.test(candidate.type ?? '')) return true;
  try {
    return PDF_PATH.test(new URL(candidate.url).pathname);
  } catch {
    return false;
  }
}

/**
 * The PDF URLs to validate for a page: http(s) only, without the fragment, deduplicated, same
 * origin unless allowed otherwise, at most `max`. Pure.
 */
export function selectPdfUrls(
  candidates: readonly PdfCandidate[],
  pageUrl: string,
  options: SelectOptions,
): string[] {
  let origin: string | undefined;
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    origin = undefined;
  }
  const urls = new Set<string>();
  for (const c of candidates) {
    if (urls.size >= options.max) break;
    if (!isPdfCandidate(c)) continue;
    let url: URL;
    try {
      url = new URL(c.url, pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (options.sameOrigin && url.origin !== origin) continue;
    url.hash = '';
    urls.add(url.href);
  }
  return [...urls];
}
