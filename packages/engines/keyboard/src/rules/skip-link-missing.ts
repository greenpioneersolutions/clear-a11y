import type { RuleMeta } from '@clear-a11y/core';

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
 * pass (ADR 0003); landmarks and headings it doesn't operate, so they don't count here.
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
