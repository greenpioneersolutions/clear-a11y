import type { RuleMeta } from '@clear-a11y/core';
import { partialRead } from '../lib/announcements.js';
import type { Announcement } from '../lib/recorder.js';

export const statusMessagePartialRule: RuleMeta = {
  id: 'at/status-message-partial',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'needs-review',
  title: 'Status message read only in part',
  description:
    'A live region updates one word or number inside its sentence ("You have <span>3</span> items in your basket"), and it is not atomic, so a screen reader reads only the changed piece: "4", with none of the words that say what it is. Screen reader users hear a bare number or word and have to go and find the message to understand it.',
  fix: 'Add aria-atomic="true" to the live region (role="status" and role="alert" are atomic already), or replace the whole message text instead of one part of it, so the full sentence is read each time.',
};

/** At most this many partial reads are reported per action. */
const MAX_PARTIAL = 3;

/**
 * Pure analysis for at/status-message-partial: the announcements, from one action, where a
 * screen reader reads only a piece of the region's sentence (`partialRead`), one per region.
 */
export function detectStatusMessagePartial(announcements: readonly Announcement[]): Announcement[] {
  const seen = new Set<string>();
  return announcements
    .filter((a) => {
      if (!partialRead(a) || seen.has(a.selector)) return false;
      seen.add(a.selector);
      return true;
    })
    .slice(0, MAX_PARTIAL);
}
