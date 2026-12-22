import type { Page } from '@clear-a11y/browser';
import type { RuleMeta } from '@clear-a11y/core';
import {
  blockContainer,
  blockPositions,
  headingAfter,
  leadContentFacts,
  leadingStopFacts,
  linkInfo,
  pageStructure,
} from '../lib/page-scripts.js';
import { isSkipButtonCandidate, isSkipLinkCandidate } from './skip-link-broken.js';
import { MAX_STOPS_BEFORE_SKIP } from './skip-link-late.js';

export const skipLinkMissingRule: RuleMeta = {
  id: 'keyboard/skip-link-missing',
  engine: 'engine-keyboard',
  wcag: ['2.4.1'],
  tier: 'needs-review',
  title: 'No way to bypass repeated blocks',
  description:
    'Keyboard users must Tab through a block of repeated navigation before reaching the content, and nothing lets them jump past it: no skip link (or one that lands before the block), no main landmark and no heading after the block. Landmarks or headings can satisfy 2.4.1, so a human decides.',
  fix: 'Add a skip link as the first focusable element (`<a href="#main">Skip to content</a>`) that lands after the navigation, mark the content with `<main id="main">`, and start it with a heading.',
};

export interface SkipLinkMissingInput {
  /** A skip link among the first stops of the block (from where the check starts). */
  hasSkipLink: boolean;
  /**
   * A `main` landmark that gets past the block (see `landmarkAfterBlock`): one that holds the
   * menu is no way past it.
   */
  hasMainLandmark: boolean;
  /** A heading that comes after the start of the block, so heading navigation can jump past it. */
  hasHeadings: boolean;
  /** Length of the run of navigation stops the check starts at (see `leadingBlockLength`). */
  leadingNavStops: number;
}

/** Leading navigation stops from which skipping becomes worth asking about. */
export const MIN_REPEATED_STOPS = 5;

/** Pure analysis for keyboard/skip-link-missing. */
export function detectSkipLinkMissing(input: SkipLinkMissingInput): boolean {
  return (
    !input.hasSkipLink &&
    !input.hasMainLandmark &&
    !input.hasHeadings &&
    input.leadingNavStops >= MIN_REPEATED_STOPS
  );
}

/** Facts about one Tab stop, read in the page, for `leadingBlockLength`. */
export interface LeadingStopFacts {
  /** Inside `nav`, `header`, `[role=navigation]` or `[role=banner]`. */
  inNav: boolean;
  /** A link or a select (a jump menu): the controls navigation is made of. */
  linkLike: boolean;
  /**
   * Characters of visible text between the previous stop and this one in document order,
   * whitespace collapsed. `null` when this stop comes before the previous one in the document.
   */
  gapChars: number | null;
}

/**
 * Visible text allowed between two stops of one navigation block: about one short sentence.
 * Menus separate their links with nothing, a bullet or a short label, and site headers often put
 * a tagline, the date or a notice between the logo and the menu; content puts paragraphs between
 * its links.
 */
export const MAX_GAP_CHARS = 100;

/**
 * How many stops, from the first one given, form one navigation block: stops inside navigation
 * markup, or links and selects packed together with no more than `MAX_GAP_CHARS` of text between
 * them (navigation laid out with tables or divs has no `nav` element to go by).
 */
export function leadingBlockLength(stops: readonly LeadingStopFacts[]): number {
  let count = 0;
  for (const [i, stop] of stops.entries()) {
    const packed =
      stop.linkLike && (i === 0 || (stop.gapChars !== null && stop.gapChars <= MAX_GAP_CHARS));
    if (!stop.inNav && !packed) break;
    count++;
  }
  return count;
}

/** Skip links followed from one landing point to the next, at most. */
export const MAX_SKIP_HOPS = 3;

/**
 * True when the keyboard engine verified that the page's repeated block can be bypassed (SC
 * 2.4.1): it activated at least one skip link, focus landed past its target, and where it landed
 * there is no further block of navigation stops left to Tab through. Only then does it record a
 * pass (ADR 0003); landmarks and headings it doesn't operate, so they don't count here. The other
 * mechanisms it operates have their own checks: `contentFirst` and `blockCollapsed`.
 */
export function bypassVerified(input: {
  workingSkipLinks: number;
  leadingNavStopsAfter: number;
}): boolean {
  return input.workingSkipLinks > 0 && input.leadingNavStopsAfter < MIN_REPEATED_STOPS;
}

/**
 * The tabbable elements after the last walked stop, in document order, that the walk didn't
 * reach: where the Tab order goes on when the walk ended early because focus was lost.
 * `tabbable` lists the page's tabbable elements in document order.
 */
export function continueInDocumentOrder(
  walked: readonly string[],
  tabbable: readonly string[],
): string[] {
  const last = walked.at(-1);
  const from = last === undefined ? -1 : tabbable.indexOf(last);
  if (from < 0) return [];
  const seen = new Set(walked);
  return tabbable.slice(from + 1).filter((s) => !seen.has(s));
}

/** One stop of the leading block for `landmarkAfterBlock`. */
export interface BlockStopPosition {
  /** Document-order position, or -1 when it has none (in a shadow root or a frame). */
  at: number;
  /** Inside `nav`, `header`, `[role=navigation]` or `[role=banner]`. */
  inNav: boolean;
}

/**
 * True when a `main` landmark gets keyboard and screen reader users past the leading block
 * (ARIA11): fewer than `MIN_REPEATED_STOPS` of the block's navigation stops are inside it. Jumping
 * to a `main` that holds the site header and menu lands in front of the same links, so it is no
 * way past them; one that starts after the menu, or one that ends before it (the content placed
 * first), is. Links packed into the content of `main` (an index page's list) are its content, not
 * a menu in front of it, so only stops in navigation markup count against it. Positions are in
 * document order; `main` is the landmark's first and last element.
 */
export function landmarkAfterBlock(
  block: readonly BlockStopPosition[],
  main: { start: number; end: number },
): boolean {
  const navInside = block.filter((s) => s.inNav && s.at >= main.start && s.at <= main.end);
  return navInside.length < MIN_REPEATED_STOPS;
}

/** What `contentFirst` needs about the top of the page. */
export interface ContentFirstFacts {
  /**
   * Characters of visible text before the first Tab stop in document order, whitespace collapsed,
   * leaving out navigation, banner, footer, complementary, dialog and alert markup and anything
   * fixed or sticky on screen (cookie bars, promos). When the page has a `main` landmark, only text
   * inside it counts.
   */
  leadTextChars: number;
  /** The first Tab stop is inside navigation markup. */
  firstStopInNav: boolean;
}

/**
 * True when the page puts its content before the repeated block, so nobody has to get past the
 * block to reach it (content placed first; ACT rule cf77f2): more than a short sentence of content
 * text (`MAX_GAP_CHARS`, the most a site header puts between its links) comes before the first
 * Tab stop, and that stop is not a navigation link.
 */
export function contentFirst(facts: ContentFirstFacts): boolean {
  return facts.leadTextChars > MAX_GAP_CHARS && !facts.firstStopInNav;
}

/** What `isBlockToggleCandidate` needs about a control among the first Tab stops. */
export interface ToggleFacts {
  /** The control's accessible name, roughly (aria-label, value or text). */
  name: string;
  /** A button, `[role=button]` or an in-page link (`href="#..."`) that is safe to press. */
  pressable: boolean;
  /** Its `aria-expanded` value, or null. */
  expanded: string | null;
  /** Its `aria-controls` names the element that holds the first stop of the block after it. */
  controlsBlock: boolean;
}

const TOGGLE_VERB = /\b(toggle|hide|collapse|close)\b/i;
const TOGGLE_OBJECT =
  /\b(menus?|nav|navigation|table of contents?|contents|toc|links|sidebar|repeated (content|blocks?|sections?))\b/i;

/**
 * True when a control before the leading block looks like one that hides it (SCR28: a collapsible
 * menu as the way past it): it controls the block, it is expanded and names a menu, or its name
 * says it hides or toggles one ("Toggle table of contents", "Hide menu", "Toggle repeated
 * content"). A control that is already collapsed (`aria-expanded="false"`) would open something
 * instead, so it isn't pressed.
 */
export function isBlockToggleCandidate(facts: ToggleFacts): boolean {
  if (!facts.pressable || facts.expanded === 'false') return false;
  if (facts.controlsBlock) return true;
  const name = facts.name.slice(0, 200);
  if (!TOGGLE_OBJECT.test(name)) return false;
  return facts.expanded === 'true' || TOGGLE_VERB.test(name);
}

/**
 * True when pressing a toggle took the whole block out of the Tab order: every stop of the block
 * (`before`, selectors) is gone from the page's Tab stops after the press (`after`). A toggle that
 * only flips `aria-expanded`, or hides the links from sight while they stay focusable, leaves them
 * in the Tab order and doesn't count.
 */
export function blockCollapsed(before: readonly string[], after: readonly string[]): boolean {
  if (before.length === 0) return false;
  const still = new Set(after);
  return before.every((s) => !still.has(s));
}

/** One skip control the engine followed: its walk index and the walk index Tab landed on. */
export interface SkipHop {
  skipIndex: number;
  landedAt: number;
}

/** Key presses from the top of the page to one Tab stop, with and without the skip controls. */
export interface TabPresses {
  /** Tab presses with no skip control: one per stop up to and including the target. */
  withoutSkip: number;
  /** Tab presses through the skip controls (Tab to each, Enter, one Tab), or null with none. */
  withSkip: number | null;
  /** Enter presses on the way: one per skip control followed. */
  enter: number;
}

/**
 * The key-press cost of reaching the walk stop `target` (usually the first stop after the
 * leading block) from the top of the page, without and with the chain of skip controls the
 * engine followed (`hops`, in order). Evidence a reviewer can weigh in seconds.
 */
export function tabPresses(target: number, hops: readonly SkipHop[]): TabPresses {
  const withoutSkip = target + 1;
  if (hops.length === 0) return { withoutSkip, withSkip: null, enter: 0 };
  let pos = -1;
  let tabs = 0;
  for (const hop of hops) {
    tabs += hop.skipIndex - pos + 1;
    pos = hop.landedAt;
  }
  tabs += Math.max(0, target - pos);
  return { withoutSkip, withSkip: tabs, enter: hops.length };
}

/** The leading block of a page, as `skip-link-missing` measures it from the top (`readLeadingBlock`). */
export interface LeadingBlockView {
  /** Selectors of the block's Tab stops, in Tab order, from the first stop of the page. */
  stops: string[];
  /** True when the block went on to the last stop given, so where it ends is not known. */
  open: boolean;
  /** The navigation container around its first stop, or the element that holds all its stops. */
  container: string | null;
  /** A skip link or skip button among the first stops, which the engine follows itself. */
  skipControl: boolean;
  /** The page puts its content before the block (`contentFirst`). */
  contentFirst: boolean;
  /** A shown `main` landmark gets past the block (`landmarkAfterBlock`). */
  mainAfterBlock: boolean;
  /** A heading comes after the block's first stop: what `skip-link-missing` counts as a way past. */
  headingAfterStart: boolean;
}

/**
 * Reads the leading block of the page from its Tab stops (`selectors`, in Tab order from the top
 * of the page, as `walkFocus` lists them) with the same page reads and decisions as
 * `skip-link-missing`: the run of navigation stops (`leadingBlockLength`), whether a `main`
 * landmark gets past it (`landmarkAfterBlock`), whether a heading comes after its start, and
 * whether a skip control or content placed first make the question moot. It follows nothing and
 * presses nothing. For the runner, which joins it with other engines (#206). Needs the page
 * helpers (`ensureHelpers`).
 */
export async function readLeadingBlock(
  page: Page,
  selectors: readonly string[],
): Promise<LeadingBlockView> {
  const ahead = selectors.slice(0, 40);
  const none: LeadingBlockView = {
    stops: [],
    open: false,
    container: null,
    skipControl: false,
    contentFirst: false,
    mainAfterBlock: false,
    headingAfterStart: false,
  };
  const first = ahead[0];
  if (first === undefined) return none;
  let skipControl = false;
  for (const selector of ahead.slice(0, MAX_STOPS_BEFORE_SKIP + 1)) {
    const info = await page.evaluate(linkInfo, selector);
    if (!info) continue;
    if (
      info.isButton ? isSkipButtonCandidate(info.name) : isSkipLinkCandidate(info.name, info.href)
    ) {
      skipControl = true;
      break;
    }
  }
  const facts = await page.evaluate(leadingStopFacts, [...ahead]);
  const count = leadingBlockLength(facts);
  const stops = ahead.slice(0, count);
  const lead = await page.evaluate(leadContentFacts, first);
  const structure = await page.evaluate(pageStructure);
  let mainAfterBlock = structure.hasMainLandmark;
  if (count >= MIN_REPEATED_STOPS && structure.hasMainLandmark) {
    const positions = await page.evaluate(blockPositions, stops);
    const block = positions.stops.map((at, i) => ({ at, inNav: facts[i]?.inNav ?? false }));
    mainAfterBlock = positions.mains.some((m) => landmarkAfterBlock(block, m));
  }
  return {
    stops,
    open: count === ahead.length,
    container: count ? await page.evaluate(blockContainer, stops) : null,
    skipControl,
    contentFirst: contentFirst(lead),
    mainAfterBlock,
    headingAfterStart: await page.evaluate(headingAfter, first),
  };
}
