import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectPageLanguageMismatch,
  pageLanguageMismatchRule,
} from '../rules/page-language-mismatch.js';
import {
  detectPartLanguageMismatch,
  partLanguageMismatchRule,
  type PartSegment,
} from '../rules/part-language-mismatch.js';
import { languageName, type LanguageVerdict } from './content-language.js';
import { atFinding, quote } from './findings.js';
import { loadLanguageDetector } from './language-detector.js';

/** Max text segments read per page, so huge pages stay fast. */
const MAX_SEGMENTS = 400;
/** Characters kept per segment; more adds nothing to a language guess. */
const MAX_SEGMENT_CHARS = 1500;
/** Characters of the page's own text judged for 3.1.1. */
const MAX_PAGE_CHARS = 6000;
/** Max part findings per page: one example of a pattern is enough to act on. */
const MAX_FINDINGS = 10;

interface RawSegment extends PartSegment {
  selector: string;
  html: string;
}

interface RawLanguageRead {
  /** `<html lang>`, or null when the page has none. */
  lang: string | null;
  segments: RawSegment[];
}

/**
 * Content language (3.1.1, 3.1.2): reads the page's text in reading order, grouped by block and by
 * the element its language comes from, and asks an offline n-gram detector whether each piece is
 * in the language its `lang` says. The detector is loaded lazily; if it can't be, the checks are
 * skipped with a warning.
 */
export async function runLanguageChecks(ctx: PageContext): Promise<Finding[]> {
  let detector;
  try {
    detector = await loadLanguageDetector();
  } catch (err) {
    ctx.log.warn(
      `engine-at: language detector unavailable, content-language checks skipped: ${String(err)}`,
    );
    return [];
  }
  await ensureHelpers(ctx.page);
  const read = await ctx.page.evaluate(readLanguageSegments, {
    max: MAX_SEGMENTS,
    maxChars: MAX_SEGMENT_CHARS,
  });
  const findings: Finding[] = [];

  // at/page-language-mismatch: all text that inherits <html lang>, read as one piece.
  const pageTexts: string[] = [];
  let pageChars = 0;
  for (const s of read.segments) {
    if (!s.inheritsPage || pageChars >= MAX_PAGE_CHARS) continue;
    pageTexts.push(s.text);
    pageChars += s.text.length;
  }
  const page = detectPageLanguageMismatch({ lang: read.lang, texts: pageTexts }, detector);
  if (page) {
    const sample = pageTexts.join(' ');
    findings.push(
      atFinding(ctx, pageLanguageMismatchRule, {
        selector: 'html',
        tier: page.tier,
        confidence: confidenceOf(page),
        message: `The page says its language is ${languageName(page.declared)} (lang="${read.lang}"), but its text reads as ${languageName(page.detected)}, for example ${quote(sample)}. Screen readers will read the whole page with ${languageName(page.declared)} pronunciation.`,
        question: `Is most of this page written in ${languageName(page.detected)} rather than ${languageName(page.declared)}? If yes, <html lang> should be "${page.detected}".`,
        evidence: { data: evidenceData(page, detector.name, sample) },
      }),
    );
  }

  // at/part-language-mismatch: each block or element with its own lang.
  let parts = 0;
  for (const s of read.segments) {
    if (parts >= MAX_FINDINGS) break;
    const v = detectPartLanguageMismatch(s, detector, { pageMismatch: page !== null });
    if (!v) continue;
    parts++;
    const text = v.phrase ?? s.text;
    const what = v.phrase
      ? `The quoted phrase ${quote(v.phrase)}`
      : s.kind === 'name'
        ? `The image name ${quote(s.text)}`
        : quote(s.text);
    const where = s.inheritsPage
      ? `has no lang of its own, so it takes the page's ${languageName(v.declared)}`
      : `is marked as ${languageName(v.declared)} (lang="${s.lang}")`;
    findings.push(
      atFinding(ctx, partLanguageMismatchRule, {
        selector: s.selector,
        tier: v.tier,
        confidence: confidenceOf(v),
        message: `${what} reads as ${languageName(v.detected)} but ${where}. Screen readers will read it with the wrong pronunciation.`,
        question: `Is ${quote(text, 60)} written in ${languageName(v.detected)}, and not a name or a term used in ${languageName(v.declared)}? If yes, it needs lang="${v.detected}".`,
        evidence: { html: s.html, data: evidenceData(v, detector.name, text) },
      }),
    );
  }
  return findings;
}

const confidenceOf = (v: LanguageVerdict) => (v.tier === 'likely' ? 0.75 : 0.5);

function evidenceData(v: LanguageVerdict, detector: string, text: string) {
  return {
    declared: v.declared,
    detected: v.detected,
    letters: v.letters,
    scoreRatio: v.ratio,
    detector,
    text: text.length > 300 ? `${text.slice(0, 299)}…` : text,
  };
}

/**
 * Runs in the page. A segment is the visible text of one block, keyed by the deeper of the block
 * and the nearest element with a `lang`, so `<span lang="fr">` inside a paragraph is its own
 * segment and its text is left out of the paragraph's. Images contribute their names in their own
 * language. Code, form fields, `translate="no"` and hidden subtrees are skipped.
 */
function readLanguageSegments(o: { max: number; maxChars: number }): RawLanguageRead {
  const h = window.__clearA11y!;
  const SKIP =
    'script, style, template, noscript, code, pre, kbd, samp, var, svg, math, textarea, select, option, iframe, object, [translate=no], [aria-hidden=true], [inert], [contenteditable]:not([contenteditable=false])';
  const root = document.documentElement;
  const isBlock = (el: Element) => {
    const d = getComputedStyle(el).display;
    return !d.startsWith('inline') && d !== 'contents';
  };
  interface Seg {
    el: Element;
    lang: string | null;
    inheritsPage: boolean;
    kind: 'text' | 'name';
    text: string;
  }
  const segs = new Map<Element, Seg>();
  const add = (el: Element, langEl: Element | null, text: string, kind: Seg['kind']) => {
    let s = segs.get(el);
    if (!s) {
      if (segs.size >= o.max) return;
      s = {
        el,
        lang: langEl ? langEl.getAttribute('lang') : null,
        inheritsPage: langEl === root,
        kind,
        text: '',
      };
      segs.set(el, s);
    }
    if (s.text.length < o.maxChars) s.text = s.text ? `${s.text} ${text}` : text;
  };
  const IMAGE = 'img, [role=img], input[type=image], area[alt]';
  const nameOf = (img: Element) => {
    const labelledBy = img.getAttribute('aria-labelledby');
    const name = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
      : (img.getAttribute('aria-label') ?? img.getAttribute('alt') ?? '');
    return name.replace(/\s+/g, ' ').trim();
  };
  const body = document.body;
  if (body) {
    // Text and images in document order. Skipped subtrees are not walked at all.
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        const el = n as Element;
        if (el.matches(SKIP) || getComputedStyle(el).display === 'none')
          return NodeFilter.FILTER_REJECT;
        return el.matches(IMAGE) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    for (let n = walker.nextNode(); n && segs.size < o.max; n = walker.nextNode()) {
      if (n.nodeType !== Node.TEXT_NODE) {
        // An image's name is text in the image's own language.
        const img = n as Element;
        const name = img.tagName === 'AREA' || h.isVisible(img) ? nameOf(img) : '';
        if (name) add(img, img.closest('[lang]'), name, 'name');
        continue;
      }
      const parent = n.parentElement;
      const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      // Text inside role=img is presentational: the image's name is read instead.
      if (!parent || !text || !h.isVisible(parent) || parent.closest('[role=img]')) continue;
      let block: Element = parent;
      while (block.parentElement && block !== body && !isBlock(block)) block = block.parentElement;
      const langEl = parent.closest('[lang]');
      const key = langEl && langEl !== block && block.contains(langEl) ? langEl : block;
      add(key, langEl, text, 'text');
    }
  }
  return {
    lang: root.getAttribute('lang'),
    segments: [...segs.values()].map((s) => ({
      selector: s.el === root ? 'html' : h.selector(s.el),
      html: h.snippet(s.el),
      text: s.text,
      lang: s.lang,
      inheritsPage: s.inheritsPage,
      kind: s.kind,
    })),
  };
}
