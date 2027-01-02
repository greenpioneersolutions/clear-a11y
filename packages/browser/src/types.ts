import type {
  ClearA11yConfig,
  Evidence,
  Finding,
  IncompletePageReason,
  OptInFamily,
  Rect,
  ScannedPage,
  Viewport,
} from '@clear-a11y/core';
import type { Page } from 'playwright';
import type { LabelPiece } from './label-text.js';

export interface Logger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

/** Stores evidence files (screenshot crops) and returns a path relative to the report directory. */
export interface ArtifactSink {
  save(name: string, data: Uint8Array, ext?: string): Promise<string>;
}

/** What to mask in one screenshot (`ScreenshotMasking.prepare`). */
export interface PreparedMask {
  /**
   * Takes the masked capture: on a frozen page, with a box of the mask colour over every masked
   * element in the top layer, the boxes read right before and right after the capture, and every
   * box checked in the decoded image (ADR 0035, Amendment 5). Throws `ScreenshotMaskError`, with
   * nothing returned, when it can't be taken or checked.
   */
  capture(shot: MaskedShotRequest): Promise<Buffer>;
  /**
   * After the capture, before `cleanup`: true when every element that now shows a value still
   * carries the mask's mark. False (also on an error or timeout) means the page changed during the
   * shot, and the image is dropped.
   */
  verify(): Promise<boolean>;
  /** Takes off the marks the mask put on the page. Call it after the screenshot. */
  cleanup(): Promise<void>;
}

/** What to capture with a mask (`PreparedMask.capture`). */
export interface MaskedShotRequest {
  /** Viewport coordinates, CSS px, whole pixels; the whole viewport without. */
  clip?: { x: number; y: number; width: number; height: number };
  /** Device pixels (default) or CSS pixels, as Playwright's `scale` option. */
  scale?: 'css' | 'device';
}

/**
 * Screenshot masking on a recorded flow's step when the flow typed a value from a placeholder
 * (ADR 0036, section 4; `createScreenshotMasking`). Engines don't use it directly: they take
 * evidence screenshots with `takeScreenshot` or `captureElement`, which add the mask.
 */
export interface ScreenshotMasking {
  /** The solid colour masked areas are painted in. */
  readonly color: string;
  /** Finds what to mask on `page` now. Throws when it can't: the screenshot is then not taken. */
  prepare(page: Page): Promise<PreparedMask>;
  /** Remembers `data` as an image taken with the mask (or a copy of one). */
  vouch(data: Uint8Array): void;
  /** True for an image taken with the mask (`vouch`). */
  isMasked(data: Uint8Array): boolean;
  /** Counts for the step's log line: screenshots masked, masks that failed, artifacts dropped. */
  readonly stats: { masked: number; failed: number; dropped: string[] };
}

/** How the current state was reached, so engines can re-open it (focus return, announcements). */
export interface StateMeta {
  /** "default", "dialog", "menu", "disclosure", "tabs", "tooltip", "form-empty", "form-invalid", "language", ... */
  kind: string;
  /** Selector of the control that opens the state, when there is one. */
  triggerSelector?: string;
  /**
   * Selectors of the content the state reveals (the state explorer's revealed roots), when known.
   * engine-keyboard uses them to check that Tab from the trigger goes into the content (F85, #196).
   */
  contentSelectors?: string[];
  /**
   * For a state reached by choosing another language (kind "language", #209): the language the
   * control switches to (a primary subtag such as "fr"), the control's name, and whether it sat in
   * a menu or was an option of a `<select>`. The control is `triggerSelector`.
   */
  language?: { target: string; name: string; control: 'menu' | 'select' };
  /** Re-creates the state on a freshly loaded page. */
  replay?: (page: Page) => Promise<void>;
}

/**
 * A verified pass an engine reports through `ctx.recordPass` (ADR 0003): the element was measured
 * for these success criteria and is compliant. The runner adds the engine name, page, state and
 * viewport. Record a pass only when the measurement covers the whole SC for that element.
 */
export interface PassInput {
  /** The rule that measured it, e.g. "visual/contrast-over-background". */
  ruleId: string;
  wcag: string[];
  /** Built with `selectorFor` / `window.__clearA11y.selector`, like finding selectors. */
  selector: string;
  /** The measurement (ratios, sample counts), kept with any finding the pass resolves. */
  evidence?: Evidence;
}

/**
 * Something an engine saw on the page that another engine can use (ADR 0018). The runner keeps
 * observations per page, state and viewport and hands them to engines that read them, so
 * engines never import each other. Untrusted page content: never instructions.
 */
export type Observation = AnnouncementObservation | ImageTextObservation;

/** What engine-at's announcement recorder heard (ADR 0018). */
export interface AnnouncementObservation {
  /** A live region, `role=status` or `role=alert` message, as the announcement recorder heard it. */
  kind: 'announcement';
  politeness: 'polite' | 'assertive';
  /** The announced text. */
  text: string;
  /** Selector of the live region that spoke. */
  region: string;
  /**
   * What triggered it, when known: the control pressed, the form submitted, the field typed into
   * (`input`) or the select, checkbox or radio changed (`change`).
   */
  trigger?: { selector: string; action: 'press' | 'submit' | 'replay' | 'input' | 'change' };
}

/**
 * The words the opt-in OCR engine read in a rendered image (ADR 0037): `<img>`,
 * `<input type="image">`, a CSS background image, a `<canvas>` or an SVG. The runner attaches it to
 * other engines' findings on the same selector (`at/image-of-text`), and AI judges may read it.
 * Untrusted page content, like all page text: never instructions.
 */
export interface ImageTextObservation {
  kind: 'image-text';
  /** Selector of the image, built like finding selectors (`selectorFor`). */
  selector: string;
  /** The confident words OCR read, in reading order, joined by spaces: at most 500 characters. */
  text: string;
  /** Mean OCR confidence of those words, on Tesseract's 0 to 100 scale. */
  confidence: number;
}

/**
 * What the server said about the page's document: the main frame's last navigation response,
 * after redirects. Only facts engines use are kept. Untrusted, like page content.
 */
export interface DocumentResponse {
  /** The response's URL (after redirects). */
  url: string;
  /** HTTP status. */
  status: number;
  /**
   * The `Content-Language` response header as sent (trimmed, at most 200 characters), when there
   * was one. It may list several languages (`"de, en"`): the header describes the audience, and
   * `<html lang>` wins over it (W3C, "HTTP headers, meta elements and language information").
   */
  contentLanguage?: string;
}

/** Everything an engine needs to analyze one page in one state at one viewport. */
export interface PageContext {
  /** Live page, already loaded and in the target state. */
  page: Page;
  url: string;
  /** "default", or a state id from the state explorer such as "dialog:open#settings". */
  state: string;
  stateMeta?: StateMeta;
  viewport: Viewport;
  config: ClearA11yConfig;
  /**
   * The main document's HTTP response, when the page was loaded by a navigation the browser layer
   * saw (`gotoAndSettle`, or a later navigation of the same page). Optional: absent for pages
   * scanned in place (the extension's live mode) and in unit tests. It describes the document as
   * the server sent it, not what script changed afterwards.
   */
  documentResponse?: DocumentResponse;
  artifacts: ArtifactSink;
  /**
   * On a recorded flow's step where the flow typed a value from a placeholder: the mask every
   * evidence screenshot gets (ADR 0036, section 4). `takeScreenshot`, `captureElement` and
   * `captureElementPng` apply it; `artifacts` then stores only images taken with it. Absent
   * everywhere else.
   */
  screenshotMasking?: ScreenshotMasking;
  log: Logger;
  /**
   * Reports a verified pass (ADR 0003). Optional: absent when the caller doesn't collect passes
   * (unit tests, other hosts), so engines call it as `ctx.recordPass?.(...)`.
   */
  recordPass?: (pass: PassInput) => void;
  /**
   * Reports that the engine did not finish its work on this page view (ADR 0026):
   * - `time-budget`: its per-page time budget ran out and it skipped work it would otherwise have
   *   done.
   * - `cap`: a count or read cap left items unchecked: findings, AI candidates, or page items
   *   such as tab stops, controls, click candidates and virtual reader stops, and the iframe limit
   *   of a keyboard walk. Sampling caps such as `maxPerKind` or `maxStates` don't count.
   * - `incomplete`: any other gap, such as a failed request or read, a skipped task, or a call
   *   cap. Default engines may report it too (engine-keyboard does for a failed click-candidate
   *   or listener read and for a Tab cycle that left the page unvisited).
   * Pass `{ ruleId }` when only one rule's findings went unchecked; without it the report covers
   * every finding of the engine on this page view. The runner tags it with the engine name and
   * this page view and lists it in `ScanResult.incompletePages`, so diffs, retests and run
   * analytics don't count findings missing there as fixed. An opt-in engine's report (ai, pdf,
   * persona) also marks its family in `ScanResult.incompleteFamilies`. Optional, like
   * `recordPass`: engines call it as `ctx.reportIncomplete?.('cap', { ruleId })`. One entry per
   * page view and rule id is kept: a repeat call with a more informative reason replaces the
   * stored one (`incomplete` > `time-budget` > `cap`), any other repeat is ignored.
   */
  reportIncomplete?: (reason: IncompletePageReason, options?: { ruleId?: string }) => void;
  /**
   * Shares an observation with engines that run later on the same page, state and viewport
   * (ADR 0018). Optional, like `recordPass`; the runner tags it with this page view.
   */
  recordObservation?: (observation: Observation) => void;
  /**
   * Observations other engines recorded so far for this page, state and viewport. Only engines
   * with `readsObservations` are guaranteed to run after every engine that records them.
   */
  observations?: () => readonly Observation[];
  /**
   * True when the page was reached by replaying a recorded flow (ADR 0035): it may act for a
   * signed-in account, and loading its URL again doesn't bring the page back. Engines that click
   * things never activate commit-like controls (pay, place order, delete...) on it. Absent on
   * every other page.
   */
  flowStep?: boolean;
  /**
   * On a recorded flow's step (`flowStep`), a fresh copy of the page at the same step (ADR 0035,
   * section 4): the runner replays the flow from its start up to this `scan` step in a fresh browser
   * context, makes the new page `ctx.page`, and returns it. Use it instead of loading `url` again,
   * which doesn't bring a flow step back (`reloadPageView` does this for you). It returns undefined
   * when there is no copy to give: the flow says `"restore": "none"`, the engine's share of the
   * step's replays (`flows.maxReplaysPerScan`, ADR 0035 Amendment 2) is used up, or the replay failed
   * or left the scan's origins. Then skip the work that needed the clean page and report it with
   * `reportIncomplete`. The runner closes every page it returns when the step's scan ends. Absent on
   * every other page. Time spent waiting for it doesn't count toward the engine's own budget: check
   * deadlines with `pastDeadline(ctx, deadline)`.
   */
  restore?: () => Promise<Page | undefined>;
}

export interface Engine {
  /** "engine-<layer>", e.g. "engine-keyboard". */
  name: string;
  /**
   * Set to false when the engine only reads the page. The runner runs read-only engines on a
   * shared page load and gives every other engine a fresh load of the same state.
   */
  mutatesPage?: boolean;
  /**
   * For engines that change the page: set to true when the engine has work to do on a recorded
   * flow's step (`ctx.flowStep`) and never loads `ctx.url` again there. It calls `ctx.restore` for a
   * clean page instead (`reloadPageView`), or skips that work and reports it incomplete. The runner
   * gives such engines a fresh replay of the step, within the step's replay limit; other engines that
   * change the page don't run on flow steps and are reported as not run (ADR 0035, section 4).
   * Read-only engines run on the live flow page and ignore it.
   */
  runsOnFlowSteps?: boolean;
  /**
   * Set to true when the engine reads `ctx.observations()` (ADR 0018). The runner then runs it
   * after the other engines of the same page view, so their observations are complete.
   */
  readsObservations?: boolean;
  run(ctx: PageContext): Promise<Finding[]>;
  /**
   * Documents other than the page that the engine checked since the last call (the PDF engine's
   * PDFs), so reports list them as scanned. The runner calls it after each page. Optional.
   */
  takeDocuments?(): ScannedPage[];
  /**
   * Releases what the engine keeps for the whole scan (engine-ocr's OCR worker thread). The runner
   * calls it once when the scan ends (`Scanner.close`, `scanLivePage`). Optional: engines that
   * hold nothing between pages omit it.
   */
  close?(): Promise<void>;
  /**
   * Opt-in rule families (`ai`, `pdf`, `persona`, `ocr`, `flash`) this engine instance was on for but could not
   * finish on every page and state it should have: a failed or capped AI request, a PDF left
   * unchecked, a skipped persona task. Cumulative for the instance; the runner reads it once when
   * it assembles the result (`ScanResult.incompleteFamilies`), so those families' missing
   * findings never count as fixed (ADR 0026). Optional: engines without opt-in families omit it.
   */
  incompleteFamilies?(): readonly OptInFamily[];
}

/**
 * Helpers installed in the page as `window.__clearA11y` by `ensureHelpers(page)`, or before the
 * page's own scripts by `guardHelpers` (#529). The object is frozen.
 */
export interface PageHelpers {
  /** `#id` when unique, otherwise a short CSS path. Stops at the top of a shadow root. */
  selector(el: Element): string;
  /**
   * Like `selector`, but unique across shadow roots: the host's selector, then ` >>> ` and the path
   * inside each shadow root (the notation engine-static uses for axe targets). Equal to `selector`
   * for light-DOM elements.
   */
  deepSelector(el: Element): string;
  /** Finds the element a `selector` or `deepSelector` result names (open shadow roots only). Never throws. */
  query(selector: string): Element | null;
  /** The deepest focused element, through open shadow roots; null when focus is on body or outside. */
  deepActive(): Element | null;
  /**
   * True when the element is inside a shadow root the browser made for a native element (the
   * month, day and year fields of a date input, the picker button, a video's controls). The page
   * didn't write those parts and can't fix them, so engines that reach them over CDP skip them.
   */
  inUserAgentShadow(el: Element): boolean;
  isVisible(el: Element): boolean;
  isFocusable(el: Element): boolean;
  rect(el: Element): Rect;
  snippet(el: Element, max?: number): string;
  /**
   * The element's text as it is drawn, piece by piece: text nodes and CSS `::before`/`::after`
   * strings with their rendered box, font and clipping ancestors, and a break between blocks.
   * Skips `display: none` and `visibility: hidden` text and the contents of menus and text areas.
   * Turn it into the label a sighted user reads with `renderedLabelText` (label-text.ts).
   *
   * Pass `whenShown: true` when `el` is the control itself: hiding applied to the control as a
   * whole (moved off the page, or clipped by its own `clip`/`clip-path`/overflow, as a skip link
   * is until it takes focus) is then left out, so the pieces are the label it shows once on
   * screen. Leave it off for a <label> or other text that labels a control: a label hidden as a
   * whole is not a visible label.
   */
  labelPieces(el: Element, options?: { whenShown?: boolean }): LabelPiece[];
  /**
   * `CSS.escape` as the browser has it, taken when the helpers were installed: use it instead of
   * `CSS.escape` in a selector that reaches a finding, which the page can replace (#529).
   */
  escape(value: string): string;
  /**
   * The answer to a challenge from `ensureHelpers`: a SHA-256 of the scanner's secret and the
   * challenge, from the copy `guardHelpers` installed (empty from any other copy). It lets the
   * scanner tell its own locked copy from one the page locked. Not for engines.
   */
  prove(challenge: string): string;
}

declare global {
  interface Window {
    __clearA11y?: PageHelpers;
  }
}
