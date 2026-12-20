/**
 * Words for comparing a page title with the page (2.4.2). A title and a heading "share a word"
 * when one of their content words matches after lower-casing and a light English stemming
 * ("Clementines" and "clementine", "harvesting" and "harvest"). Words like "the", "of", "page"
 * and "home" carry no topic and are left out.
 */

/** Function words, and words every page title can use without saying what the page is about. */
const STOP_WORDS = new Set(
  (
    'a an and are as at be by for from has have how i in into is it its my no not of on or our ' +
    'so than that the their this to was we what when where which who why will with you your ' +
    'page pages home homepage site website web welcome official online'
  ).split(' '),
);

/** Strips the most common English endings so word forms of one word compare equal. */
export function stem(word: string): string {
  let w = word.replace(/['’]s$/, '');
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && /(ch|sh|x|ss)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

/** The content words of a text, stemmed, in order, without repeats. */
export function contentWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
  const out: string[] = [];
  for (const raw of words) {
    if (STOP_WORDS.has(raw)) continue;
    // Single letters carry no topic; single digits and numbers do ("Step 2").
    if (raw.length < 2 && !/\p{N}/u.test(raw)) continue;
    const w = stem(raw);
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** The content words of `a` that are also content words of `b`. */
export function sharedWords(a: string, b: string): string[] {
  const other = new Set(contentWords(b));
  return contentWords(a).filter((w) => other.has(w));
}
