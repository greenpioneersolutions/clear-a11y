import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectFrameLanguageMissing,
  frameLanguageMissingRule,
  frameLangToSuggest,
  suggestFrameLanguage,
  type FrameLanguageInput,
} from '../rules/frame-language-missing.js';
import { languageName } from './content-language.js';
import { atFinding, quote } from './findings.js';
import type { LanguageDetector } from './language-detector.js';

/** Frames read per page, at most. */
const MAX_FRAMES = 20;
/** Characters of a frame's text kept. */
const MAX_FRAME_CHARS = 2000;

/** One same-origin frame of the page, and its document's language attributes and text. */
export interface RawFrameLanguage extends FrameLanguageInput {
  selector: string;
  html: string;
  /** The framed document's address (`about:srcdoc` for a `srcdoc` frame). */
  url: string;
  /** The framed document's `<html>` start tag, for evidence. */
  rootTag: string;
}

/**
 * Framed documents with no language (3.1.1, #562): reads every same-origin `<iframe>` and `<frame>`
 * of the page (cross-origin and sandboxed frames can't be read and are left out) and reports the
 * visible ones whose document has text but no `lang`. `pageLang` is the page's own `lang`, offered
 * in the fix when the detector doesn't read the frame's text as another language.
 */
export async function runFrameLanguageChecks(
  ctx: PageContext,
  detector: LanguageDetector,
  pageLang: string | null,
): Promise<Finding[]> {
  let frames: RawFrameLanguage[];
  try {
    await ensureHelpers(ctx.page);
    frames = await ctx.page.evaluate(readFrameLanguages, {
      max: MAX_FRAMES,
      maxChars: MAX_FRAME_CHARS,
    });
  } catch (err) {
    ctx.log.warn(`engine-at: frame languages not read: ${String(err)}`);
    return [];
  }
  return judgeFrameLanguages(ctx, frames, detector, pageLang);
}

/** Pure: turns the frames read into findings. Exported for tests. */
export function judgeFrameLanguages(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  frames: readonly RawFrameLanguage[],
  detector: LanguageDetector,
  pageLang: string | null,
): Finding[] {
  const findings: Finding[] = [];
  for (const frame of frames) {
    if (!detectFrameLanguageMissing(frame)) continue;
    const detected = suggestFrameLanguage(frame.text, detector);
    const suggest = frameLangToSuggest(detected, pageLang);
    const reads = detected ? ` Its text reads as ${languageName(detected)}.` : '';
    const around = pageLang?.trim() ? ` (lang="${pageLang.trim()}")` : '';
    const sample = quote(frame.text, 60);
    findings.push(
      atFinding(ctx, frameLanguageMissingRule, {
        selector: frame.selector,
        confidence: 0.6,
        message: `The document in this frame has no lang, so its text, for example ${quote(frame.text)}, has no language of its own. A frame doesn't take the language of the page around it${around}, so screen readers may read this text with the user's default voice and pronunciation.${reads}`,
        question: suggest
          ? `A frame doesn't take the language of the page around it. Should this frame's document set its own language, lang="${suggest}" on its <html>, so screen readers read ${sample} with the right pronunciation?`
          : `A frame doesn't take the language of the page around it. Should this frame's document set its own language on its <html>, so screen readers read ${sample} with the right pronunciation?`,
        ...(suggest
          ? {
              fix: `Add lang="${suggest}" to the <html> element of the framed document (for a srcdoc frame, in the srcdoc markup), or the code of whatever language its text is in. A lang on the <iframe> element itself does not reach the document inside it.`,
            }
          : {}),
        evidence: {
          html: frame.html,
          data: {
            frameUrl: frame.url,
            frameRoot: frame.rootTag,
            ...(pageLang?.trim() ? { pageLang: pageLang.trim() } : {}),
            ...(detected ? { detected, detector: detector.name } : {}),
            text: frame.text.length > 300 ? `${frame.text.slice(0, 299)}…` : frame.text,
          },
        },
      }),
    );
  }
  return findings;
}

/**
 * Runs in the page. Each `<iframe>` and `<frame>` whose document the page can read (same origin,
 * not sandboxed to an opaque origin) and that has an `<html>` root: its language attributes, its
 * visible text, and whether the frame is drawn and exposed to assistive technology. Frames inside
 * frames are not read.
 */
function readFrameLanguages(o: { max: number; maxChars: number }): RawFrameLanguage[] {
  const h = window.__clearA11y!;
  const out: RawFrameLanguage[] = [];
  for (const el of document.querySelectorAll<HTMLIFrameElement>('iframe, frame')) {
    if (out.length >= o.max) break;
    let doc: Document | null = null;
    try {
      doc = el.contentDocument;
    } catch {
      doc = null;
    }
    const root = doc?.documentElement;
    if (!doc || !root) continue;
    const body = doc.body;
    const text = (body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, o.maxChars);
    const attrs = [...root.attributes].map((a) => ` ${a.name}="${a.value}"`).join('');
    const startTag = `<${root.localName}${attrs}>`;
    out.push({
      selector: h.selector(el),
      html: h.snippet(el),
      url: doc.URL,
      rootTag: startTag.length > 200 ? `${startTag.slice(0, 199)}…` : startTag,
      htmlRoot: root.namespaceURI === 'http://www.w3.org/1999/xhtml' && root.localName === 'html',
      htmlLang: root.getAttribute('lang'),
      xmlLang:
        root.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') ??
        root.getAttribute('xml:lang'),
      bodyLang: body?.getAttribute('lang') ?? null,
      text,
      visible: h.isVisible(el) && !el.closest('[aria-hidden="true"], [inert]'),
    });
  }
  return out;
}
