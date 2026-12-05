import type { Tier } from '@clear-a11y/core';
import type { VerdictValue } from '../schema.js';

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
  verdict?: { verdict: VerdictValue; note?: string };
  focusPath?: OverlayFocusStop[];
  /** Set when the state could not be restored. */
  stateNote?: string;
}

/** Messages the overlay sends to Node. Validated there: the page is untrusted. */
export type OverlayMessage =
  | { type: 'verdict'; findingId: string; verdict: VerdictValue; note?: string }
  | { type: 'back' }
  | { type: 'finish' }
  | { type: 'manual'; sc: string; note: string }
  | { type: 'ready' };

/** The overlay's page-side API, installed as `window[OVERLAY_GLOBAL]`. */
export interface OverlayApi {
  show(item: OverlayItem): void;
  /** Announces a message in the panel's status region. */
  status(text: string): void;
  /** Leaves the "new issue" form after the Node side saved the issue. */
  manualDone(text: string): void;
  /** The element chosen for a new issue (read by Node through a handle). */
  picked(): Element | null;
  /** Removes everything the overlay added. */
  destroy(): void;
}
