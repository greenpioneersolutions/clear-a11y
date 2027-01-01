import type { Tier } from '@clear-a11y/core';
import type { HeadingOutline, LabelList } from '../outline.js';
import type { GroupMode, VerdictValue } from '../schema.js';
import type { LiveReading, ScreenReaderView } from '../screen-reader.js';
import type { TitleTable } from '../titles.js';

/** Name of the Playwright binding the overlay calls, and of its page-side API object. */
export const BINDING_NAME = '__clearA11yReviewSend';
export const OVERLAY_GLOBAL = '__clearA11yReviewOverlay';
/** Tag name of the overlay's host element (its content lives in a shadow root). */
export const OVERLAY_TAG = 'clear-a11y-review';

export interface OverlayCriterion {
  sc: string;
  title: string;
  level: string;
}

export interface OverlayConfig {
  binding: string;
  global: string;
  tag: string;
  /** Random per session. Messages without it are ignored by the Node side. */
  token: string;
  /** Success criteria offered for new issues. */
  criteria: OverlayCriterion[];
}

export interface OverlayFocusStop {
  index: number;
  selector: string;
  name?: string;
  /** Page coordinates from the scan: used when the selector no longer matches. */
  rect?: { x: number; y: number; width: number; height: number };
  backward?: boolean;
}

/** The same problem repeated elsewhere (#177): what the overlay says about the item's group. */
export interface OverlayGroup {
  /** Instances of this problem in scope, this one included. */
  instances: number;
  /** Distinct pages they are on. */
  pages: number;
  /**
   * `representative`: the verdict can apply to the group. `spot-check`: checking a group decision.
   * `member`: the group is judged one by one.
   */
  role: 'representative' | 'spot-check' | 'member';
  /** Representative: the modes offered, and the one selected when the item opens. */
  modes?: GroupMode[];
  mode?: GroupMode;
  /** Spot-check: the group's verdict being checked, and which check this is. */
  groupVerdict?: 'confirmed' | 'rejected';
  check?: { n: number; of: number };
}

/** What the overlay shows for one queued finding. Plain data: it crosses into the page. */
export interface OverlayItem {
  findingId: string;
  /** 1-based position in the queue. */
  position: number;
  total: number;
  /** Items still without a verdict. */
  pending: number;
  tier: Tier;
  tierLabel: string;
  /** "2.4.7 Focus Visible (AA)", or "Best practice". */
  criteria: string;
  rule: string;
  message: string;
  question?: string;
  fix?: string;
  selector: string;
  /** "default" or the state label, e.g. "dialog:open#settings". */
  state: string;
  /** `carried`: one sentence saying where a verdict carried from an earlier review came from. */
  verdict?: { verdict: VerdictValue; note?: string; carried?: string };
  /**
   * Something carried from an earlier review that the tester can undo with "Ask again": `group`
   * for the representative of a carried group decision (#177), `verdict` for a carried verdict.
   */
  reopen?: 'group' | 'verdict';
  /** An earlier verdict that was not carried, and why it is asked again (#178). */
  earlier?: string;
  focusPath?: OverlayFocusStop[];
  /** Set when the state could not be restored. */
  stateNote?: string;
  /** Set when other in-scope findings are the same problem. */
  group?: OverlayGroup;
  /** What the last verdict did to other instances ("Agreed for 22 other instances"). */
  notice?: string;
  /** 2.4.2 questions: every page's title next to its main heading (#203 item 5). */
  titles?: TitleTable;
  /** `at/heading-outline` questions: the page's heading outline with the start of each section (#202). */
  outline?: HeadingOutline;
  /** Label questions: the labels of the form the field is in, read on the live page (#202). */
  labels?: LabelList;
  /**
   * What a screen reader would say for this finding, from the evidence it carries: the
   * announcement, the virtual screen reader's reading and the accessibility tree (#182 item 3).
   */
  screenReader?: ScreenReaderView;
  /**
   * Reading-order findings (#199 item 6): each item's box in page CSS px, numbered in the order a
   * screen reader reads them, for the numbers drawn over the page, and one sentence saying so.
   */
  readingOrder?: { boxes: OverlayOrderBox[]; text: string };
  /**
   * Images-of-text questions (#210 item 5): every candidate on the page view, asked as one
   * question. The panel shows a checkbox per image instead of Agree and Disagree.
   */
  gallery?: OverlayGallery;
}

/** One image of a gallery. Plain data: it crosses into the page. */
export interface OverlayGalleryImage {
  findingId: string;
  /** 1-based number in the gallery. */
  n: number;
  selector: string;
  /** What the engine read about the image (page text: shown as text). */
  caption: string;
  /** A crop of the image on the live page (a `data:` URI), when screenshots are on. */
  crop?: string;
  /** Checked when the panel opens. */
  marked: boolean;
  /** Where its answer so far came from, when not from this gallery. */
  answered?: string;
}

/** A page's images-of-text gallery. */
export interface OverlayGallery {
  question: string;
  images: OverlayGalleryImage[];
}

/** One numbered item of a reading-order finding, in page (document) CSS px from the scan. */
export interface OverlayOrderBox {
  n: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One row of the sample list at a page stop (#183 item 4). */
export interface OverlaySampleRow {
  /** Path and query of the page (the whole URL when it is on another site). */
  page: string;
  /** Its template id, e.g. "t2". */
  template: string;
  /** "Reviewed", "Not reviewed (moved on)" or "Not reviewed yet". */
  status: string;
  /** The page on screen. */
  current: boolean;
}

/**
 * A page stop of a review that walks a WCAG-EM sample (#183 item 4): after the page's findings, the
 * tester checks the rest of the page by hand and marks it reviewed. Plain data: it crosses into the
 * page.
 */
export interface OverlayPageStop {
  url: string;
  /** Path and query, for display. */
  page: string;
  /** 1-based position in the review walk, its length, and the stops still open. */
  position: number;
  total: number;
  pending: number;
  /** 1-based position in the sample, and the sample's size. */
  n: number;
  of: number;
  /** "In the sample as the example of its template." */
  why: string;
  /** "Template t2: 12 pages found with this layout." */
  template: string;
  /** What was decided on the page: "You decided 3 of its 4 findings." */
  found: string;
  /** The tester's earlier mark, when they come back to the page. */
  review?: { status: 'reviewed' | 'skipped'; note?: string };
  /** Set when the page did not load. */
  stateNote?: string;
  notice?: string;
  /** The sample around this page, in review order. */
  sample: { rows: OverlaySampleRow[]; more: number };
}

/** Messages the overlay sends to Node. Validated there: the page is untrusted. */
export type OverlayMessage =
  | { type: 'verdict'; findingId: string; verdict: VerdictValue; note?: string; mode?: GroupMode }
  /** A gallery answer (#210): `findingId` is the item on screen, `marked` the images marked. */
  | { type: 'gallery'; findingId: string; marked: string[]; note?: string }
  | { type: 'page'; url: string; status: 'reviewed' | 'skipped'; note?: string }
  | { type: 'reopen'; findingId: string }
  | { type: 'back' }
  | { type: 'finish' }
  | { type: 'manual'; sc: string; note: string }
  /** Read the focused or chosen element with the virtual screen reader (#398). */
  | { type: 'read' }
  | { type: 'ready' };

/** The overlay's page-side API, installed as `window[OVERLAY_GLOBAL]`. */
export interface OverlayApi {
  show(item: OverlayItem): void;
  /** Shows a page stop of a sample walk (#183 item 4). */
  showPage(stop: OverlayPageStop): void;
  /** Announces a message in the panel's status region. */
  status(text: string): void;
  /** Leaves the "new issue" form after the Node side saved the issue. */
  manualDone(text: string): void;
  /** The element chosen for a new issue (read by Node through a handle). */
  picked(): Element | null;
  /**
   * The element of the reading the tester asked for (#398), while it is pending: the element
   * chosen for a new issue in that form, else the page element that had focus last, else the
   * finding's element. Read by Node through a handle.
   */
  readTarget(): Element | null;
  /** Shows the virtual screen reader's reading of `readTarget()`; ignored when none is pending. */
  showReading(reading: LiveReading): void;
  /**
   * The page elements that had focus, oldest first, up to and including the last visit to `el`,
   * with how focus got there (#182). Empty when `el` never had focus. A click on the page starts
   * a new trail.
   */
  focusTrail(el: Element | null): { elements: Element[]; via: ('key' | 'pointer' | 'other')[] };
  /** Hides (`true`) or shows the overlay, for screenshots of the page; resolves once painted. */
  capturing(on: boolean): Promise<void>;
  /** Removes everything the overlay added. */
  destroy(): void;
}
