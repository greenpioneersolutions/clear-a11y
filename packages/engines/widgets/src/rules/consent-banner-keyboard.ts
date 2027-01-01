import type { RuleMeta } from '@clear-a11y/core';
import type { Problem, Step } from '../lib/types.js';

export const consentBannerKeyboardRule: RuleMeta = {
  id: 'widgets/consent-banner-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '2.4.3'],
  tier: 'likely',
  title: 'Keyboard users reach a cookie or consent banner before the page it covers',
  description:
    'Presses Tab from the top of a freshly loaded page (and Shift+Tab, for banners at the end of the page) and counts the stops before focus reaches the cookie or consent banner shown at load. A banner no key reaches can only be answered with a mouse (2.1.1). A banner that blocks the page (a backdrop or aria-modal) while focus first goes through the controls hidden behind it, or a banner reached only after many stops, puts the page in the wrong order for keyboard users (2.4.3).',
  fix: 'Put the banner at the start of the page (first in the DOM, or move focus to it when it appears) so keyboard users meet it first. A banner that blocks the page until people choose is a modal dialog: give it role="dialog", aria-modal="true" and a name, move focus into it, and make the page behind it inert. Use native buttons for Accept, Reject and Settings.',
};

/** More Tab stops than this before a non-blocking banner and it is asked about. */
export const LATE_BANNER_STOPS = 10;

export interface ConsentBannerObservation {
  banner: string;
  /** The banner covers the page with a backdrop, says aria-modal="true", or the page is inert. */
  blocking: boolean;
  /**
   * Tab presses from the top of the page until focus was in the banner: 0 when focus starts in
   * it, null when the walk didn't get there.
   */
  tabStops: number | null;
  /** Shift+Tab presses from the top until focus was in the banner (null: not within the few tried). */
  shiftTabStops: number | null;
  /** Tab presses tried. */
  walked: number;
  steps: Step[];
}

const base = { ruleId: consentBannerKeyboardRule.id };

/**
 * Pure: judges one cookie or consent banner from the Tab walk. Never a `violation`: the banner is
 * recognized by its words and position, and the walk has a cap.
 *
 * - `likely` (2.1.1): neither the Tab walk nor a few Shift+Tab presses reach it.
 * - `likely` (2.4.3): it blocks the page, and Tab from the top reaches it only after stops behind
 *   it, or not at all (Shift+Tab doesn't count here: people tab forward from the top).
 * - `needs-review` (2.4.3): it doesn't block the page, and it takes more than
 *   `LATE_BANNER_STOPS` Tab stops (and no quick Shift+Tab) to reach.
 *
 * A focused element the banner covers completely is keyboard/focus-obscured's (2.4.11).
 */
export function evaluateConsentBanner(obs: ConsentBannerObservation): Problem[] {
  const { tabStops, shiftTabStops } = obs;
  if (tabStops === null && shiftTabStops === null) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'likely',
        confidence: 0.7,
        selector: obs.banner,
        message: `Neither ${obs.walked} presses of Tab from the top of the page nor a few presses of Shift+Tab reach this cookie or consent banner, so keyboard users may not be able to answer it${obs.blocking ? ', and it blocks the page' : ''}.`,
        data: { steps: obs.steps, blocking: obs.blocking },
      },
    ];
  }
  if (obs.blocking && (tabStops === null || tabStops > 1)) {
    return [
      {
        ...base,
        wcag: ['2.4.3'],
        tier: 'likely',
        confidence: 0.75,
        selector: obs.banner,
        message:
          tabStops === null
            ? `This consent banner blocks the page, but focus doesn't start in it and ${obs.walked} presses of Tab from the top don't reach it (only Shift+Tab does): keyboard users go through the controls hidden behind it.`
            : `This consent banner blocks the page, but focus doesn't start in it: keyboard users go through ${tabStops - 1} control${tabStops === 2 ? '' : 's'} hidden behind it before they reach it.`,
        data: { steps: obs.steps, tabStops, shiftTabStops },
      },
    ];
  }
  const first = Math.min(tabStops ?? Infinity, shiftTabStops ?? Infinity);
  if (!obs.blocking && first > LATE_BANNER_STOPS) {
    return [
      {
        ...base,
        wcag: ['2.4.3'],
        tier: 'needs-review',
        confidence: 0.4,
        selector: obs.banner,
        message: `Keyboard users reach this cookie or consent banner only after ${first - 1} other stops, while it is shown over the page from the start.`,
        question:
          'The banner comes late in the Tab order. Can keyboard users work with the page without answering it first, and is nothing they need hidden behind it?',
        data: { steps: obs.steps, tabStops, shiftTabStops },
      },
    ];
  }
  return [];
}
