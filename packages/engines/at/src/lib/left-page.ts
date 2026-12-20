/** Where an action started: the page's address, read in the page just before the action. */
export interface PageBefore {
  href: string;
}

/** The page just after the action, or null when it could not be read (a new page is loading). */
export interface PageAfter {
  href: string;
  /** The document the action started in still holds its mark (it was not replaced). */
  sameDocument: boolean;
}

/**
 * Pure: did the action leave the page? Yes when a new document replaced it, when the page can't
 * be read, or when its address changed (a route change in place: a link, `pushState` or a new
 * fragment). Read in the page right after the action, so an address the click handler changes
 * is seen every time, not only when the browser's navigation event happens to arrive first.
 */
export function actionLeftPage(before: PageBefore, after: PageAfter | null): boolean {
  if (!after || !after.sameDocument) return true;
  return after.href !== before.href;
}
