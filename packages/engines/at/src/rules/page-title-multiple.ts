import type { RuleMeta } from '@clear-a11y/core';
import { contentWords } from '../lib/title-words.js';

export const pageTitleMultipleRule: RuleMeta = {
  id: 'at/page-title-multiple',
  engine: 'engine-at',
  wcag: ['2.4.2'],
  tier: 'needs-review',
  title: 'More than one title element, and the first one fits the page less well',
  description:
    'The page has more than one `<title>` element with different text, and a later one describes the page better than the first. Browsers and screen readers use only the first `<title>` in the document, so people hear and see the title that fits the page less well. This usually happens when a template and a page, or a server and a client-side script, each add a title.',
  fix: "Keep exactly one `<title>`, in the `<head>`, and make it the one that says what the page is. Remove the template's or layout's title, or let the page set it through your framework's head manager (Next.js `metadata`, React 19 `<title>`, `react-helmet`, Vue `useHead`, Angular `Title`).",
};

export interface PageTitleMultipleInput {
  /** The text of every HTML `<title>` element in the document, in document order (not SVG titles). */
  titles: string[];
  /** Text from the page to compare the titles with: its main heading and a part of its visible text. */
  pageText: string;
}

export interface PageTitleMultipleResult {
  /** The first title: the one browsers use. */
  used: string;
  /** The later title that fits the page best. */
  better: string;
  /** How many of each title's content words appear on the page. */
  usedFit: number;
  betterFit: number;
  /** False when the page has no text to compare with: then any later, different title is reported. */
  compared: boolean;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

/** How many of a title's content words appear in the page's words. */
function fit(title: string, pageWords: Set<string>): number {
  return contentWords(title).filter((w) => pageWords.has(w)).length;
}

/**
 * Pure analysis for at/page-title-multiple. Only titles with text count, and titles with the same
 * text count once, so an empty `<title>` in the body or a repeated identical title is left alone
 * (ACT `2779a5` passed examples 2 and 3). It reports when a later title shares more words with
 * the page than the first, the one browsers use (ACT `c4a8a4` failed example 2), and stays quiet
 * when the first fits at least as well (passed example 2). With no page text to compare with,
 * any later, different title is reported, since a person must pick.
 */
export function detectMultipleTitles(
  input: PageTitleMultipleInput,
): PageTitleMultipleResult | undefined {
  const first = normalize(input.titles[0] ?? '');
  // An empty first title is the empty-title rule's (static/document-title) to report.
  if (!first) return undefined;
  const seen = new Set([first.toLowerCase()]);
  const later: string[] = [];
  for (const t of input.titles.slice(1)) {
    const text = normalize(t);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    later.push(text);
  }
  if (!later.length) return undefined;

  const pageWords = new Set(contentWords(input.pageText));
  if (!pageWords.size) {
    return { used: first, better: later[0]!, usedFit: 0, betterFit: 0, compared: false };
  }
  const usedFit = fit(first, pageWords);
  let better = later[0]!;
  let betterFit = fit(better, pageWords);
  for (const t of later.slice(1)) {
    const f = fit(t, pageWords);
    if (f > betterFit) {
      better = t;
      betterFit = f;
    }
  }
  if (betterFit <= usedFit) return undefined;
  return { used: first, better, usedFit, betterFit, compared: true };
}
