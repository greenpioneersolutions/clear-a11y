import type { RuleMeta } from '@clear-a11y/core';
import {
  findSameNameLinkGroups,
  normalizeLinkText,
  type LinkGroup,
  type LinkInfo,
} from './link-text-generic.js';

export const linkSameNameDifferentDestinationRule: RuleMeta = {
  id: 'at/link-same-name-different-destination',
  engine: 'engine-at',
  wcag: ['2.4.4'],
  tier: 'needs-review',
  title: 'Same link name for different destinations',
  description:
    'Two or more links have the same name ("Contact us", "ACT rules") and the same context (list items above them, table headers, description and heading before them), each standing alone in its paragraph, list item or cell, but go to different URLs. If the pages serve different purposes, screen reader users who list or tab through links cannot tell which is which. Different URLs can still serve one purpose (a redirect, a copy of the page), so this is a question for a person.',
  fix: 'If the links go to different things, name each one for where it goes ("Contact us by chat", "Contact us by phone"), or give each its own context in the same sentence, list item or table cell, or an aria-describedby description. If they serve the same purpose, no change is needed.',
};

/** Most groups asked about per page, so a long product list stays readable. */
export const MAX_SAME_NAME_GROUPS = 10;

/**
 * Pure analysis for at/link-same-name-different-destination: same-name groups whose name is not
 * on the generic list (those are at/link-text-generic's, at `likely`). Only the destination can
 * show whether two URLs serve the same purpose (ACT rule fd3a94 passes some that do), so each
 * group becomes one question.
 *
 * Links that share a sentence with other text are left out: the words next to each link ("Learn
 * more (About us) and get in touch (About us)") are context that this check can't split per link,
 * and most such pairs in ACT fd3a94 pass. A group is asked about when its links stand alone in
 * their paragraph, list item or cell, or sit in no sentence at all.
 */
export function findSameNameDifferentDestinationGroups(links: readonly LinkInfo[]): LinkGroup[] {
  return findSameNameLinkGroups(links)
    .filter((g) => !g.generic && g.links.every((l) => !normalizeLinkText(l.blockText)))
    .slice(0, MAX_SAME_NAME_GROUPS);
}
