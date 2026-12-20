import { createHash } from 'node:crypto';
import type { Page } from '@clear-a11y/browser';

/**
 * Title recording (2.4.2, #203 item 3): the address, title, main heading and load type of each page
 * view in a flow someone drives (a Playwright test, a recorded flow). Recording only reads the
 * page. The checks that compare the steps (a stale title after a client-side route change, one
 * title on different pages) are the runner's.
 */

/** How a page view was reached: a new document, or a client-side route change in the same one. */
export type TitleLoad = 'document' | 'same-document';

/** One recorded page view. */
export interface TitleStep {
  /** The address at the time of the read. */
  url: string;
  /** `document.title`. */
  title: string;
  /** The main heading: the first visible `<h1>` in `<main>`, else the first visible `<h1>`. */
  heading?: string;
  /** A short hash of the start of the main content's text, to tell views apart without a heading. */
  contentKey?: string;
  load: TitleLoad;
  /** The state name the caller gave the view ("default" unless it named one). */
  state: string;
  /** The viewport name the view was read at. */
  viewport: string;
}

/** What one read of a page returns. `documentId` changes with every document load, never on a route change. */
export interface TitleSnapshot {
  url: string;
  title: string;
  heading?: string;
  contentKey?: string;
  documentId: string;
}

/** Characters of the main content's text hashed into `contentKey`. */
export const TITLE_TEXT_CHARS = 2000;
/** Steps kept per recorder; later ones are dropped. */
export const MAX_TITLE_STEPS = 500;
/** Longest wait for an app to set the title after a client-side route change, in ms. */
export const TITLE_SETTLE_MS = 1_500;
const POLL_MS = 100;

/** In-page read: the raw view (address, title, heading, start of the main text, document id). */
export interface RawTitleView {
  url: string;
  title: string;
  heading?: string;
  text: string;
  documentId: string;
}

/**
 * Runs in the page: the address, title, main heading (the first visible `<h1>` in `<main>`, else
 * the first visible `<h1>`), the start of the main content's text and the document's time origin.
 * The time origin is fixed for a document's life, so it tells a client-side route change (same
 * value) from a document load (a new one) without writing anything to the page.
 */
export function readRawTitleView(maxChars: number): RawTitleView {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element) => el.getClientRects().length > 0;
  const main = document.querySelector('main, [role=main]');
  const pick = (root: ParentNode | null) =>
    root
      ? [...root.querySelectorAll('h1, [role=heading][aria-level="1"]')].find(
          (el) => visible(el) && clean(el.textContent),
        )
      : undefined;
  const h1 = pick(main) ?? pick(document);
  const scope = (main ?? document.body) as HTMLElement | null;
  return {
    url: location.href,
    title: document.title,
    ...(h1 ? { heading: clean(h1.textContent).slice(0, 200) } : {}),
    text: maxChars > 0 ? clean(scope?.innerText).slice(0, maxChars) : '',
    documentId: String(performance.timeOrigin),
  };
}

/** A snapshot from a raw in-page read: the text becomes a short hash. Pure. */
export function toTitleSnapshot(raw: RawTitleView): TitleSnapshot {
  return {
    url: raw.url,
    title: raw.title,
    ...(raw.heading ? { heading: raw.heading } : {}),
    ...(raw.text
      ? { contentKey: createHash('sha256').update(raw.text).digest('hex').slice(0, 16) }
      : {}),
    documentId: raw.documentId,
  };
}

/** Reads a page's title snapshot. Read-only. */
export async function readTitleSnapshot(
  page: Page,
  maxChars = TITLE_TEXT_CHARS,
): Promise<TitleSnapshot> {
  return toTitleSnapshot(await page.evaluate(readRawTitleView, maxChars));
}

/** A new document unless the read came from the same document as the step before it. Pure. */
export function titleLoadOf(
  previous: Pick<TitleSnapshot, 'documentId'> | undefined,
  next: Pick<TitleSnapshot, 'documentId'>,
): TitleLoad {
  return previous && previous.documentId === next.documentId ? 'same-document' : 'document';
}

/**
 * True when a read may have come before the app set the new title: the same document, a new
 * address, and the title the previous step had. Routers often set the title after rendering. Pure.
 */
export function mayBeUnsettled(previous: TitleSnapshot | undefined, next: TitleSnapshot): boolean {
  return (
    !!previous &&
    previous.documentId === next.documentId &&
    previous.url !== next.url &&
    previous.title === next.title
  );
}

/** The same view read twice in a row (another scan of the same page and state): not a new step. Pure. */
export function isSameView(
  previous: TitleStep | undefined,
  previousSnapshot: TitleSnapshot | undefined,
  next: TitleSnapshot,
  state: string,
): boolean {
  return (
    !!previous &&
    !!previousSnapshot &&
    previousSnapshot.documentId === next.documentId &&
    previous.url === next.url &&
    previous.title === next.title &&
    previous.heading === next.heading &&
    previous.state === state
  );
}

export interface TitleRecorderOptions {
  /** Reads a page. Default `readTitleSnapshot`; tests pass a fake. */
  read?: (page: Page) => Promise<TitleSnapshot>;
  /** Longest wait for the title after a client-side route change. Default `TITLE_SETTLE_MS`. */
  settleMs?: number;
  /** Waits between reads while settling. Default a real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Steps kept. Default `MAX_TITLE_STEPS`. */
  maxSteps?: number;
}

export interface RecordTitleOptions {
  state?: string;
  viewport: string;
  /** False once the caller moved on (the page navigated again): the step is not recorded. */
  isCurrent?: () => boolean;
}

/**
 * Records the title of each page view of one page, in order, with how the view was reached. Call
 * `record` after each step of a flow (a test's scan, a navigation). After a client-side route
 * change that kept the old title it reads again for up to `settleMs`, since routers often set the
 * title after the new view renders. A read that fails (the page navigated or closed) records
 * nothing.
 */
export class TitleRecorder {
  private readonly recorded: TitleStep[] = [];
  private last: TitleSnapshot | undefined;
  private readonly read: (page: Page) => Promise<TitleSnapshot>;
  private readonly settleMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxSteps: number;

  constructor(options: TitleRecorderOptions = {}) {
    this.read = options.read ?? ((page) => readTitleSnapshot(page));
    this.settleMs = options.settleMs ?? TITLE_SETTLE_MS;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxSteps = options.maxSteps ?? MAX_TITLE_STEPS;
  }

  /** The steps so far, in order. */
  steps(): TitleStep[] {
    return [...this.recorded];
  }

  /** Reads the page now and records the view; returns the new step, or undefined when none was recorded. */
  async record(page: Page, options: RecordTitleOptions): Promise<TitleStep | undefined> {
    const current = options.isCurrent ?? (() => true);
    const state = options.state ?? 'default';
    let snap = await this.read(page).catch(() => undefined);
    if (!snap || !current()) return undefined;
    for (let waited = 0; mayBeUnsettled(this.last, snap) && waited < this.settleMs;) {
      await this.sleep(POLL_MS);
      waited += POLL_MS;
      const again = await this.read(page).catch(() => undefined);
      if (!again || !current()) return undefined;
      // A document load while waiting ends the wait: the read is of another document.
      snap = again;
    }
    const previous = this.recorded.at(-1);
    if (isSameView(previous, this.last, snap, state)) return undefined;
    const step: TitleStep = {
      url: snap.url,
      title: snap.title,
      ...(snap.heading ? { heading: snap.heading } : {}),
      ...(snap.contentKey ? { contentKey: snap.contentKey } : {}),
      load: titleLoadOf(this.last, snap),
      state,
      viewport: options.viewport,
    };
    this.last = snap;
    if (this.recorded.length >= this.maxSteps) return undefined;
    this.recorded.push(step);
    return step;
  }
}
