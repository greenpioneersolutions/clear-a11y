import { ensureHelpers, type Page, type PageContext } from '@clear-a11y/browser';
import type { Finding, IncompletePageReason } from '@clear-a11y/core';
import {
  detectPageLanguage,
  pageLanguageGap,
  pageLanguageMismatchRule,
  type PageLanguageGap,
  type PageLanguageResult,
} from '../rules/page-language-mismatch.js';
import {
  detectPartLanguageMismatch,
  detectPassageLanguageMismatch,
  partLanguageMismatchRule,
} from '../rules/part-language-mismatch.js';
import { languageName, type LanguageVerdict } from './content-language.js';
import { loadFallbackDetector, type FallbackDetector } from './fallback-detector.js';
import { runFrameLanguageChecks } from './frame-language.js';
import { atFinding, quote } from './findings.js';
import {
  confidenceWithHeader,
  describeClaims,
  languageClaims,
  withResponseHeader,
  type LanguageClaim,
  type RawClaimSources,
} from './language-claims.js';
import { loadLanguageDetector, type LanguageDetector } from './language-detector.js';
import { scriptName, writtenIn } from './language-script.js';

/** Max text segments read per page, so huge pages stay fast. */
const MAX_SEGMENTS = 400;
/** Characters kept per segment. */
const MAX_SEGMENT_CHARS = 2000;
/** Characters judged per element's text (the detector reads it in windows, up to about this). */
const MAX_GROUP_CHARS = 6000;
/** Max part findings per page: one example of a pattern is enough to act on. */
const MAX_FINDINGS = 10;

/** One block's text, or one image's name, and the element its language comes from. */
export interface RawSegment {
  selector: string;
  html: string;
  text: string;
  kind: 'text' | 'name';
  /** Index into `RawLanguageRead.langs` of the nearest element with `lang`, or -1 for none. */
  langIndex: number;
}

/** An element with a `lang` attribute that some text takes its language from. */
export interface RawLangElement {
  selector: string;
  html: string;
  lang: string;
  /** `<html>` (or `<body>` when `<html>` has no `lang`): the page's default language. */
  page: boolean;
}

export interface RawLanguageRead {
  langs: RawLangElement[];
  segments: RawSegment[];
  /** The page's other language claims (#209), when they could be read. */
  claims?: RawClaimSources;
}

/**
 * Content language (3.1.1, 3.1.2): reads the page's text in reading order and groups it by the
 * element its language comes from. Each group is judged as one piece (the page's group for 3.1.1,
 * every other `lang` element for 3.1.2); inside a group that matched, single passages and quoted
 * phrases are judged on their own (3.1.2). The detector is loaded lazily; if it can't be, the
 * checks are skipped with a warning. The fallback detector for the page's language (#209) is loaded
 * the same way; without it, the page is judged by eld, the script check and the claims alone.
 * Same-origin frames whose document has no `lang` are checked here too (`runFrameLanguageChecks`).
 */
export async function runLanguageChecks(ctx: PageContext): Promise<Finding[]> {
  let detector: LanguageDetector;
  try {
    detector = await loadLanguageDetector();
  } catch (err) {
    ctx.log.warn(
      `engine-at: language detector unavailable, content-language checks skipped: ${String(err)}`,
    );
    return [];
  }
  let fallback: FallbackDetector | undefined;
  try {
    fallback = await loadFallbackDetector();
  } catch (err) {
    ctx.log.warn(`engine-at: fallback language detector unavailable: ${String(err)}`);
  }
  const read = await readPageLanguage(ctx.page);
  let claims: RawClaimSources | undefined;
  try {
    claims = await ctx.page.evaluate(readClaimSources);
  } catch (err) {
    // The claims only add to the text checks: without them the page is judged on its text alone.
    ctx.log.warn(`engine-at: page language claims not read: ${String(err)}`);
  }
  // The Content-Language response header describes the document as it was served: only the
  // default state is that document (a switched or opened state may have changed text and lang).
  const header = ctx.state === 'default' ? ctx.documentResponse?.contentLanguage : undefined;
  claims = withResponseHeader(claims, ctx.url, header);
  const full = claims ? { ...read, claims } : read;
  const findings = judgeLanguageRead(ctx, full, detector, fallback);
  // Same-origin frames whose document sets no language (#562): a frame doesn't take the page's.
  const pageLang = read.langs.find((l) => l.page)?.lang ?? null;
  findings.push(...(await runFrameLanguageChecks(ctx, detector, pageLang)));
  // Say what wasn't checked (#209, ADR 0026): a page too short to judge, or in a language the
  // detector doesn't know, is listed as not checked for this rule instead of passing silently.
  // Too little text has its own reason, which isn't a gap: it doesn't make the run partial
  // (ADR 0026 Amendment 1). An unknown language is a gap (`incomplete`).
  const gap = findings.some((f) => f.ruleId === pageLanguageMismatchRule.id)
    ? null
    : pageLanguageGapOf(full, detector, fallback);
  if (gap) {
    ctx.reportIncomplete?.(incompleteReasonOf(gap), { ruleId: pageLanguageMismatchRule.id });
    ctx.log.debug(`engine-at: page language not checked on ${ctx.url}: ${gap}`, {
      ruleId: pageLanguageMismatchRule.id,
      reason: gap,
    });
  }
  return findings;
}

/** Reads the page's text grouped by the element its language comes from (`readLanguageSegments`). */
export async function readPageLanguage(page: Page): Promise<RawLanguageRead> {
  await ensureHelpers(page);
  return page.evaluate(readLanguageSegments, { max: MAX_SEGMENTS, maxChars: MAX_SEGMENT_CHARS });
}

/**
 * Pure: the element that sets the page's language and the text that takes it (capped like the
 * check reads it), or null when no text takes the page's language.
 */
export function pageTextOf(read: RawLanguageRead): { el: RawLangElement; texts: string[] } | null {
  const index = read.langs.findIndex((l) => l.page);
  const el = read.langs[index];
  if (!el) return null;
  const texts = read.segments.filter((s) => s.langIndex === index).map((s) => s.text);
  return texts.length ? { el, texts: capped(texts) } : null;
}

/** Pure: the `incompletePages` reason for a language gap (ADR 0026 Amendment 1). */
export function incompleteReasonOf(gap: PageLanguageGap): IncompletePageReason {
  return gap === 'too-little-text' ? 'too-little-text' : 'incomplete';
}

/**
 * Pure: why at/page-language-mismatch couldn't check this read (`pageLanguageGap`), or null. A page
 * with no text that takes its language has nothing to check, so it isn't a gap.
 */
export function pageLanguageGapOf(
  read: RawLanguageRead,
  detector: LanguageDetector,
  fallback?: FallbackDetector,
): PageLanguageGap | null {
  const page = pageTextOf(read);
  if (!page) return null;
  const claims = read.claims ? languageClaims(read.claims) : [];
  return pageLanguageGap({ lang: page.el.lang, texts: page.texts, claims }, detector, fallback);
}

/**
 * Turns a page read into findings. `fallback` is the second detector for the page's language,
 * asked only when eld can't judge it. Exported for tests.
 */
export function judgeLanguageRead(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  read: RawLanguageRead,
  detector: LanguageDetector,
  fallback?: FallbackDetector,
): Finding[] {
  const findings: Finding[] = [];
  const claims = read.claims ? languageClaims(read.claims) : [];
  let parts = 0;
  const groups = new Map<number, RawSegment[]>();
  for (const s of read.segments) {
    if (s.langIndex < 0) continue;
    const list = groups.get(s.langIndex) ?? [];
    list.push(s);
    groups.set(s.langIndex, list);
  }
  // Page first, then the other lang elements in reading order.
  const order = [...groups.keys()].sort(
    (a, b) => Number(read.langs[b]?.page) - Number(read.langs[a]?.page) || a - b,
  );
  for (const index of order) {
    const el = read.langs[index];
    const segments = groups.get(index) ?? [];
    if (!el || !segments.length) continue;
    const texts = capped(segments.map((s) => s.text));
    const sample = texts.join(' ');
    if (el.page) {
      const result = detectPageLanguage({ lang: el.lang, texts, claims }, detector, fallback);
      if (result) {
        findings.push(
          pageFinding(ctx, el, result, sample, detector.name, claims, fallback?.name ?? ''),
        );
        continue;
      }
    } else if (parts < MAX_FINDINGS) {
      const v = detectPartLanguageMismatch({ lang: el.lang, texts }, detector);
      if (v) {
        parts++;
        findings.push(
          atFinding(ctx, partLanguageMismatchRule, {
            selector: el.selector,
            tier: v.tier,
            confidence: confidenceOf(v),
            message: `${quote(sample)} is marked as ${languageName(v.declared)} (lang="${el.lang}") but reads as ${languageName(v.detected)}. Screen readers will read it with the wrong pronunciation.`,
            question: `Is ${quote(sample, 60)} written in ${languageName(v.detected)}, and not a name or a term used in ${languageName(v.declared)}? If yes, its lang should be "${v.detected}".`,
            evidence: { html: el.html, data: evidenceData(v, detector.name, sample) },
          }),
        );
        continue;
      }
    }
    // The group matched as a whole: look for single passages in another language. A group of one
    // segment was judged above already, apart from its quotes.
    for (const s of segments) {
      if (parts >= MAX_FINDINGS) break;
      const v = detectPassageLanguageMismatch(
        { text: s.text, lang: el.lang, kind: s.kind },
        detector,
      );
      if (!v || (segments.length === 1 && !v.phrase)) continue;
      parts++;
      const text = v.phrase ?? s.text;
      const what = v.phrase
        ? `The quoted phrase ${quote(v.phrase)}`
        : s.kind === 'name'
          ? `The image name ${quote(s.text)}`
          : quote(s.text);
      findings.push(
        atFinding(ctx, partLanguageMismatchRule, {
          selector: s.selector,
          tier: v.tier,
          confidence: confidenceOf(v),
          message: `${what} reads as ${languageName(v.detected)} but has no lang of its own, so it takes ${languageName(v.declared)} from ${el.page ? 'the page' : `its container (lang="${el.lang}")`}. Screen readers will read it with the wrong pronunciation.`,
          question: `Is ${quote(text, 60)} written in ${languageName(v.detected)}, and not a name or a term used in ${languageName(v.declared)}? If yes, it needs lang="${v.detected}".`,
          evidence: { html: s.html, data: evidenceData(v, detector.name, text) },
        }),
      );
    }
  }
  return findings;
}

/**
 * The at/page-language-mismatch finding for one result, worded for its basis. `claims` are all
 * the page's other language claims: the response header among them moves the confidence a step
 * (`confidenceWithHeader`).
 */
function pageFinding(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  el: RawLangElement,
  result: PageLanguageResult,
  sample: string,
  detectorName: string,
  claims: readonly LanguageClaim[],
  fallbackName = '',
): Finding {
  const base = { selector: el.selector, tier: result.verdict.tier };
  const header = claims.find((c) => c.source === 'http-header');
  // The language the finding says the page is in, for the header's agreement.
  const found =
    result.basis === 'detector' || result.basis === 'fallback'
      ? result.verdict.detected
      : result.basis === 'claims'
        ? result.verdict.claimed
        : (result.detected ??
          (header && writtenIn(header.lang, result.verdict.foundScript) ? header.lang : ''));
  const confidence = (c: number) => confidenceWithHeader(c, claims, result.verdict.declared, found);
  const headerData = header ? { contentLanguageHeader: header.value } : {};
  const claimData = (list: LanguageClaim[]) =>
    list.length ? { claims: list.map((c) => ({ source: c.source, value: c.value })) } : {};
  const agreed = (list: LanguageClaim[]) =>
    list.length ? ` The page's other language claims agree: ${describeClaims(list)}.` : '';
  if (result.basis === 'detector') {
    const v = result.verdict;
    return atFinding(ctx, pageLanguageMismatchRule, {
      ...base,
      confidence: confidence(confidenceOf(v)),
      message: `The page says its language is ${languageName(v.declared)} (lang="${el.lang}"), but its text reads as ${languageName(v.detected)}, for example ${quote(sample)}. Screen readers will read the page with ${languageName(v.declared)} pronunciation.${agreed(result.agreeing)}`,
      question: `Is most of this page written in ${languageName(v.detected)} rather than ${languageName(v.declared)}? If yes, the page's lang should be "${v.detected}".`,
      evidence: {
        data: {
          basis: 'detector',
          ...evidenceData(v, detectorName, sample),
          ...claimData(result.agreeing),
          ...headerData,
        },
      },
    });
  }
  if (result.basis === 'fallback') {
    const v = result.verdict;
    const why =
      result.primary === 'unsupported-language'
        ? `The main language detector doesn't know ${languageName(v.declared)}`
        : "The main language detector couldn't tell which language the text is in";
    return atFinding(ctx, pageLanguageMismatchRule, {
      ...base,
      confidence: confidence(0.5),
      message: `The page says its language is ${languageName(v.declared)} (lang="${el.lang}"), but a second language detector reads its text as ${languageName(v.detected)}, for example ${quote(sample)}. ${why}, so only the second one judged it. If the page is in ${languageName(v.detected)}, screen readers will read it with ${languageName(v.declared)} pronunciation.${agreed(result.agreeing)}`,
      question: `A second language detector reads this page as ${languageName(v.detected)}, but its lang says ${languageName(v.declared)}. Is most of the page written in ${languageName(v.detected)}, so that its lang should be "${v.detected}"?`,
      evidence: {
        data: {
          basis: 'fallback',
          declared: v.declared,
          detected: v.detected,
          letters: v.letters,
          declaredScore: v.declaredScore,
          margin: v.margin,
          ...(v.runnerUp ? { runnerUp: v.runnerUp } : {}),
          detector: fallbackName,
          primaryDetector: detectorName,
          primaryResult: result.primary,
          text: clip(sample),
          ...claimData(result.agreeing),
          ...headerData,
        },
      },
    });
  }
  if (result.basis === 'script') {
    const v = result.verdict;
    const script = scriptName(v.foundScript);
    const reads = result.detected ? ` It reads as ${languageName(result.detected)}.` : '';
    return atFinding(ctx, pageLanguageMismatchRule, {
      ...base,
      confidence: confidence(v.tier === 'likely' ? 0.85 : 0.6),
      message: `The page says its language is ${languageName(v.declared)} (lang="${el.lang}"), but its text is written in the ${script} script, which ${languageName(v.declared)} isn't written in, for example ${quote(sample)}.${reads} Screen readers will read the page with ${languageName(v.declared)} pronunciation, or skip the text.${agreed(result.agreeing)}`,
      question: result.detected
        ? `Is most of this page written in ${languageName(result.detected)} rather than ${languageName(v.declared)}? If yes, the page's lang should be "${result.detected}".`
        : `Is most of this page written in a language that uses the ${script} script, rather than ${languageName(v.declared)}? If yes, set the page's lang to that language.`,
      evidence: {
        data: {
          basis: 'script',
          declared: v.declared,
          ...(result.detected ? { detected: result.detected, detector: detectorName } : {}),
          expectedScripts: v.expectedScripts,
          foundScript: v.foundScript,
          foundShare: v.foundShare,
          letters: v.letters,
          text: clip(sample),
          ...claimData(result.agreeing),
          ...headerData,
        },
      },
    });
  }
  const v = result.verdict;
  const reading = v.detected
    ? ` Its text leans towards ${languageName(v.detected)} too, but is too close to call on its own.`
    : " Its text alone can't settle which language it is in.";
  return atFinding(ctx, pageLanguageMismatchRule, {
    ...base,
    confidence: confidence(v.detected ? 0.55 : 0.45),
    message: `The page says its language is ${languageName(v.declared)} (lang="${el.lang}"), but ${describeClaims(v.claims)}.${reading} If the page is in ${languageName(v.claimed)}, screen readers will read it with ${languageName(v.declared)} pronunciation.`,
    question: `Is this page written in ${languageName(v.claimed)} rather than ${languageName(v.declared)}? If yes, the page's lang should be "${v.claimed}".`,
    evidence: {
      data: {
        basis: v.detected ? 'claims+detector' : 'claims',
        declared: v.declared,
        claimed: v.claimed,
        ...(v.detected
          ? { detected: v.detected, scoreRatio: v.ratio, detector: detectorName }
          : {}),
        ...(v.letters !== undefined ? { letters: v.letters } : {}),
        text: clip(sample),
        ...claimData(v.claims),
        ...headerData,
      },
    },
  });
}

const clip = (text: string) => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

function capped(texts: string[]): string[] {
  const out: string[] = [];
  let chars = 0;
  for (const t of texts) {
    if (chars >= MAX_GROUP_CHARS) break;
    out.push(t);
    chars += t.length + 1;
  }
  return out;
}

const confidenceOf = (v: LanguageVerdict) => (v.tier === 'likely' ? 0.75 : 0.5);

function evidenceData(v: LanguageVerdict, detector: string, text: string) {
  return {
    declared: v.declared,
    detected: v.detected,
    letters: v.letters,
    scoreRatio: v.ratio,
    detector,
    text: clip(text),
  };
}

/**
 * Runs in the page. The page's language claims besides `lang`: `<meta http-equiv=
 * "content-language">`, `og:locale`, `<link rel="alternate" hreflang>` (with `href` resolved) and
 * the address. Attribute names and the values of `http-equiv` and `rel` are matched without case.
 */
function readClaimSources(): RawClaimSources {
  const contents = (selector: string) =>
    [...document.querySelectorAll(selector)].map((m) => m.getAttribute('content') ?? '');
  return {
    url: location.href,
    contentLanguage: contents('meta[http-equiv="content-language" i][content]'),
    ogLocale: contents('meta[property="og:locale" i][content]'),
    alternates: [
      ...document.querySelectorAll<HTMLLinkElement>('link[rel~="alternate" i][hreflang][href]'),
    ].map((l) => ({ hreflang: l.getAttribute('hreflang') ?? '', href: l.href })),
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
  const IMAGE = 'img, [role=img], input[type=image], area[alt]';
  const root = document.documentElement;
  const body = document.body;
  // The page's default language: <html lang>, or <body lang> when <html> has none.
  const pageEl = root.hasAttribute('lang') ? root : body?.hasAttribute('lang') ? body : null;
  const isBlock = (el: Element) => {
    const d = getComputedStyle(el).display;
    return !d.startsWith('inline') && d !== 'contents';
  };
  /** `display: contents` boxes have no size of their own: judge visibility by the nearest box. */
  const visible = (el: Element) => {
    let box: Element | null = el;
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
    return !!box && h.isVisible(box);
  };
  const nameOf = (img: Element) => {
    const labelledBy = img.getAttribute('aria-labelledby');
    const ariaLabel = img.getAttribute('aria-label')?.trim();
    const name = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
      : ariaLabel || (img.getAttribute('alt') ?? '');
    return name.replace(/\s+/g, ' ').trim();
  };

  const langs: RawLangElement[] = [];
  const langIndex = new Map<Element, number>();
  const indexOf = (el: Element | null): number => {
    if (!el) return -1;
    let i = langIndex.get(el);
    if (i === undefined) {
      i = langs.length;
      langIndex.set(el, i);
      langs.push({
        selector: el === root ? 'html' : h.selector(el),
        html: h.snippet(el),
        lang: el.getAttribute('lang') ?? '',
        page: el === pageEl,
      });
    }
    return i;
  };
  /** Nearest element with a `lang`, taking a `<body lang>` that stands in for `<html>`'s. */
  const langElOf = (el: Element) => el.closest('[lang]');

  interface Seg {
    el: Element;
    langIndex: number;
    kind: 'text' | 'name';
    text: string;
  }
  const segs = new Map<Element, Seg>();
  const add = (el: Element, langEl: Element | null, text: string, kind: Seg['kind']) => {
    let s = segs.get(el);
    if (!s) {
      if (segs.size >= o.max) return;
      s = { el, langIndex: indexOf(langEl), kind, text: '' };
      segs.set(el, s);
    }
    if (s.text.length < o.maxChars) s.text = s.text ? `${s.text} ${text}` : text;
  };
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
        if (name) add(img, langElOf(img), name, 'name');
        continue;
      }
      const parent = n.parentElement;
      const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      // Text inside role=img is presentational: the image's name is read instead.
      if (!parent || !text || !visible(parent) || parent.closest('[role=img]')) continue;
      let block: Element = parent;
      while (block.parentElement && block !== body && !isBlock(block)) block = block.parentElement;
      const langEl = langElOf(parent);
      const key = langEl && langEl !== block && block.contains(langEl) ? langEl : block;
      add(key, langEl, text, 'text');
    }
  }
  return {
    langs,
    segments: [...segs.values()].map((s) => ({
      selector: h.selector(s.el),
      html: h.snippet(s.el),
      text: s.text,
      kind: s.kind,
      langIndex: s.langIndex,
    })),
  };
}
