import { createFinding, type Finding, type RuleMeta } from '@clear-a11y/core';
import type { PageLink } from '@clear-a11y/crawler';
import {
  normalizeTitle,
  pageKey,
  quote,
  RUNNER_ENGINE,
  shortPath,
  type PageTitleView,
} from './page-titles.js';

/**
 * What other pages call a page (2.4.2, #203 lead 2). Links on the pages a scan visited name the
 * pages they lead to, and that text is evidence for the destination's title: a person deciding
 * whether a title describes its page can see what the site itself calls the page. This pass only
 * adds evidence and asks: it never drops, settles or raises the tier of a finding. Only links
 * between pages the scan already loaded are used; nothing is fetched.
 */

export const pageTitleUnlikeLinksRule: RuleMeta = {
  id: 'at/page-title-unlike-links',
  engine: RUNNER_ENGINE,
  wcag: ['2.4.2'],
  tier: 'needs-review',
  title: 'Title shares no words with the links that lead to the page',
  description:
    'Links on other pages of the scan call this page one thing, and its title and main heading call it something else, with no word in common. Screen readers announce the title first when a page opens, and it names the browser tab, so a title that does not match what the link promised can make people think they reached the wrong page.',
  fix: 'Start the title with what the page is, in the words people followed to get there, then the site name: if links to the page say "Returns and refunds", use `<title>Returns and refunds – Northwind Gardens</title>`. If the title is right and the links are vague, improve the link text instead.',
};

/** Rules this module reports (registered through `allRules()`). */
export const incomingLinkTitleRules: readonly RuleMeta[] = [pageTitleUnlikeLinksRule];

/** The links read on one scanned page (`PageScanResult.pageLinks`). */
export interface PageLinksView {
  url: string;
  links: readonly PageLink[];
}

/** One text that links to a page use, and the pages those links are on. */
export interface IncomingLink {
  text: string;
  /** Pages with a link to this page with this text, in scan order (at most `MAX_FROM`). */
  from: string[];
  /** How many pages have such a link. */
  pageCount: number;
}

/** Different link texts kept per destination. */
export const MAX_INCOMING_TEXTS = 10;
/** Linking pages kept per link text. */
const MAX_FROM = 5;
/** Link texts named in a message or question. */
const LISTED_TEXTS = 3;
/** Pages of a site-level finding given incoming links in its evidence. */
const EVIDENCE_PAGES = 50;
/** Characters of a title, heading or link text looked at for words. */
const WORD_CHARS = 300;

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The texts of links on other scanned pages that point at each scanned page, keyed by `pageKey`.
 * Links to pages outside `scanned` (default: the pages in `pages`), links from a page to itself and
 * empty texts are left out. Texts are compared without case or extra spaces; each destination keeps
 * its `MAX_INCOMING_TEXTS` texts used by the most pages (ties in scan order). Pure.
 */
export function incomingLinkTexts(
  pages: readonly PageLinksView[],
  scanned: Iterable<string> = pages.map((p) => p.url),
): Map<string, IncomingLink[]> {
  const targets = new Set([...scanned].map(pageKey));
  const byTarget = new Map<string, Map<string, IncomingLink>>();
  const fromSeen = new Set<string>();
  for (const page of pages) {
    const from = pageKey(page.url);
    for (const link of page.links) {
      const to = pageKey(link.href);
      if (to === from || !targets.has(to)) continue;
      const text = collapse(link.text);
      const key = normalizeTitle(text);
      if (!key) continue;
      const seen = `${to}\u0000${key}\u0000${from}`;
      if (fromSeen.has(seen)) continue;
      fromSeen.add(seen);
      const texts = byTarget.get(to) ?? new Map<string, IncomingLink>();
      byTarget.set(to, texts);
      const entry = texts.get(key) ?? { text, from: [], pageCount: 0 };
      texts.set(key, entry);
      entry.pageCount += 1;
      if (entry.from.length < MAX_FROM) entry.from.push(page.url);
    }
  }
  const out = new Map<string, IncomingLink[]>();
  for (const [to, texts] of byTarget) {
    const list = [...texts.values()]
      .map((l, i) => ({ l, i }))
      .sort((a, b) => b.l.pageCount - a.l.pageCount || a.i - b.i)
      .map(({ l }) => l)
      .slice(0, MAX_INCOMING_TEXTS);
    out.set(to, list);
  }
  return out;
}

/** Words that carry no topic (English). */
const STOP_WORDS: ReadonlySet<string> = new Set(
  'a an and are as at be by for from has have in into is it its of on or our the their this to us we with you your'.split(
    ' ',
  ),
);

/** Link words that say where a link sits or what it does, not what the page is about. */
const GENERIC_LINK_WORDS: ReadonlySet<string> = new Set(
  'back click continue details go here home homepage index learn link main menu more next open page prev previous read see skip start top view'.split(
    ' ',
  ),
);

/** Letters and digits; one class with one quantifier, so matching stays linear. */
const WORD = /[\p{L}\p{N}]+/gu;

/**
 * The topic words of a title, heading or link text: lowercased (NFKC), split on anything that is
 * not a letter or digit, without common English stop words and one-letter Latin words. Unique, in
 * order. Pure.
 */
export function contentWords(text: string): string[] {
  const words = normalizeTitle(text.slice(0, WORD_CHARS)).match(WORD) ?? [];
  const kept = words.filter(
    (w) => !STOP_WORDS.has(w) && (w.length > 1 || w.charCodeAt(0) > 0x2e7f),
  );
  return [...new Set(kept)];
}

/** The words of a link text that describe a page, without generic link words ("Read more", "Home"). Pure. */
export function describingWords(text: string): string[] {
  return contentWords(text).filter((w) => !GENERIC_LINK_WORDS.has(w));
}

const stem = (w: string) => {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};

/** One word, ignoring a plural ending, or one a prefix of the other when the shorter has 4 letters or more ("deliver", "delivery"). Pure. */
export function sameWord(a: string, b: string): boolean {
  const x = stem(a);
  const y = stem(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && long.startsWith(short);
}

/** True when the two word lists have a word in common (`sameWord`). Pure. */
export function sharesWord(a: readonly string[], b: readonly string[]): boolean {
  return a.some((x) => b.some((y) => sameWord(x, y)));
}

/** Incoming links whose text describes a page (`describingWords`), in the order given. Pure. */
export function describingLinks(links: readonly IncomingLink[]): IncomingLink[] {
  return links.filter((l) => describingWords(l.text).length > 0);
}

/**
 * The incoming links that make a title worth asking about, or undefined when it isn't: the title
 * has topic words, at least one incoming link text describes the page, and the title shares no word
 * with the page's main heading or with any describing link text. Pure.
 */
export function titleUnlikeLinks(
  view: Pick<PageTitleView, 'title' | 'heading'>,
  links: readonly IncomingLink[],
): IncomingLink[] | undefined {
  const titleWords = contentWords(view.title);
  if (!titleWords.length) return undefined;
  const describing = describingLinks(links);
  if (!describing.length) return undefined;
  if (view.heading && sharesWord(titleWords, contentWords(view.heading))) return undefined;
  if (describing.some((l) => sharesWord(titleWords, contentWords(l.text)))) return undefined;
  return describing;
}

/** A title start suggested by incoming links: the describing text used by the most pages. Pure. */
export function suggestedTitle(links: readonly IncomingLink[]): string | undefined {
  const [best] = describingLinks(links);
  if (!best) return undefined;
  const t = collapse(best.text);
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
}

const listTexts = (links: readonly IncomingLink[]) => {
  const shown = links.slice(0, LISTED_TEXTS).map((l) => quote(l.text, 60));
  const more = links.length - LISTED_TEXTS;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
};

const linkEvidence = (links: readonly IncomingLink[]) =>
  links.map((l) => ({ text: l.text, from: [...l.from], pageCount: l.pageCount }));

/** Rules whose findings judge a page's title, and so get the incoming links as evidence. */
const isTitleRule = (ruleId: string) =>
  ruleId === 'static/document-title' ||
  (ruleId.startsWith('at/page-title-') && ruleId !== pageTitleUnlikeLinksRule.id);

/** The pages a title finding is about: its own, then any listed in `evidence.data.pages`. */
const pagesOf = (f: Finding): string[] => {
  const listed = f.evidence.data?.['pages'];
  const urls = [f.page.url];
  if (Array.isArray(listed))
    for (const p of listed) {
      if (typeof p === 'string') urls.push(p);
      else if (p && typeof p === 'object' && typeof (p as { url?: unknown }).url === 'string')
        urls.push((p as { url: string }).url);
    }
  const seen = new Set<string>();
  return urls.filter((u) => {
    const k = pageKey(u);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * A title finding with the incoming links of its pages: `evidence.data.incomingLinks` (one entry
 * per page that has any), the link texts before its question, and a title suggested from them in
 * its fix. Tier, confidence, target and id stay as they were. Unchanged when no page has incoming
 * links. Pure.
 */
export function withIncomingLinks(
  f: Finding,
  incoming: ReadonlyMap<string, readonly IncomingLink[]>,
): Finding {
  const entries = pagesOf(f)
    .map((page) => ({ page, links: incoming.get(pageKey(page)) ?? [] }))
    .filter((e) => e.links.length > 0)
    .slice(0, EVIDENCE_PAGES);
  if (!entries.length) return f;
  const single = entries.length === 1 && pageKey(entries[0]?.page ?? '') === pageKey(f.page.url);
  const context = single
    ? `Links on other pages of this scan call this page ${listTexts(entries[0]?.links ?? [])}.`
    : `Links on other pages of this scan call ${entries
        .slice(0, LISTED_TEXTS)
        .map((e) => `${shortPath(e.page)} ${listTexts(e.links.slice(0, 2))}`)
        .join(
          '; ',
        )}${entries.length > LISTED_TEXTS ? ` and ${entries.length - LISTED_TEXTS} more pages` : ''}.`;
  const suggestions = entries
    .map((e) => ({ page: e.page, title: suggestedTitle(e.links) }))
    .filter((s): s is { page: string; title: string } => !!s.title);
  const suggestion = single
    ? suggestions[0]
      ? ` Links to this page suggest a title starting with "${suggestions[0].title}", followed by the site name.`
      : ''
    : suggestions.length
      ? ` Links to these pages suggest titles starting with ${suggestions
          .slice(0, LISTED_TEXTS)
          .map((s) => `"${s.title}" (${shortPath(s.page)})`)
          .join(', ')}, followed by the site name.`
      : '';
  return {
    ...f,
    ...(f.question ? { question: `${context} ${f.question}` } : {}),
    ...(f.fix && suggestion ? { fix: `${f.fix}${suggestion}` } : {}),
    evidence: {
      ...f.evidence,
      data: {
        ...f.evidence.data,
        incomingLinks: entries.map((e) => ({ page: e.page, links: linkEvidence(e.links) })),
      },
    },
  };
}

/** One `at/page-title-unlike-links` question for a page and the incoming links its title doesn't match. Pure. */
export function unlikeLinksFinding(view: PageTitleView, links: readonly IncomingLink[]): Finding {
  const title = quote(view.title);
  const texts = listTexts(links);
  const suggestion = suggestedTitle(links);
  return createFinding({
    ruleId: pageTitleUnlikeLinksRule.id,
    wcag: pageTitleUnlikeLinksRule.wcag,
    tier: pageTitleUnlikeLinksRule.tier,
    confidence: 0.4,
    engine: RUNNER_ENGINE,
    page: { url: view.url, state: 'default', viewport: view.viewport },
    target: { selector: 'title' },
    message: `The title ${title} shares no words with ${view.heading ? `the main heading ${quote(view.heading, 60)} or ` : ''}the links that lead to this page from other pages of the scan (${texts}). Screen readers announce the title first and it names the browser tab, so a title that doesn't match what the link promised can make people think they reached the wrong page.`,
    question: `Links on other pages of this scan call this page ${texts}, and its title is ${title}. Does the title say what this page is?`,
    fix: suggestion
      ? `${pageTitleUnlikeLinksRule.fix} Here the links suggest a title starting with "${suggestion}", followed by the site name.`
      : pageTitleUnlikeLinksRule.fix,
    evidence: {
      html: `<title>${collapse(view.title)}</title>`,
      data: {
        title: collapse(view.title),
        ...(view.heading ? { heading: collapse(view.heading) } : {}),
        incomingLinks: [{ page: view.url, links: linkEvidence(links) }],
        ...(suggestion ? { suggestedTitle: suggestion } : {}),
      },
    },
  });
}

/**
 * The incoming-link pass, after the site title pass (`siteTitlePass`): every title finding about a
 * page that links on other scanned pages point at gets those link texts as evidence and context for
 * its question (`withIncomingLinks`), and a page with no title finding whose title shares no word
 * with its main heading or its incoming link texts gets one `at/page-title-unlike-links` question.
 * No finding is dropped, settled or changed in tier. `views` are the pages' title views in scan
 * order and `pages` their links (`PageScanResult.pageLinks`). Pure.
 */
export function incomingLinkTitlePass(
  findings: readonly Finding[],
  views: readonly PageTitleView[],
  pages: readonly PageLinksView[],
): Finding[] {
  const incoming = incomingLinkTexts(pages, [
    ...pages.map((p) => p.url),
    ...views.map((v) => v.url),
  ]);
  if (!incoming.size) return [...findings];
  const titled = new Set<string>();
  const out = findings.map((f) => {
    if (!isTitleRule(f.ruleId)) return f;
    for (const u of pagesOf(f)) titled.add(pageKey(u));
    return withIncomingLinks(f, incoming);
  });
  const done = new Set<string>();
  for (const view of views) {
    const key = pageKey(view.url);
    if (done.has(key)) continue;
    done.add(key);
    if (titled.has(key)) continue;
    const unlike = titleUnlikeLinks(view, incoming.get(key) ?? []);
    if (unlike) out.push(unlikeLinksFinding(view, unlike));
  }
  return out;
}
