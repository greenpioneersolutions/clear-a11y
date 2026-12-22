import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  closeContext,
  isGenericLinkText,
  normalizeLinkText,
  type LinkInfo,
} from './link-text-generic.js';

export const linkPurposeUnclearRule: RuleMeta = {
  id: 'at/link-purpose-unclear',
  engine: 'engine-at',
  wcag: ['2.4.4'],
  tier: 'likely',
  title: 'Link with no purpose and no context',
  description:
    'A link whose name says nothing about where it goes, with nothing around it that does: a name made only of symbols ("»", "→", "."), a lone generic link ("More", "Click here") with no sentence, list item, table header, description or heading to explain it, or generic link text whose explaining words are hidden from everyone with display:none or visibility:hidden. Screen reader users who list or tab through links hear the name alone and cannot tell where the link goes.',
  fix: 'Give the link text that says where it goes ("Read the football report"). Or put the explanation next to it in the same sentence, list item or table cell, or point aria-describedby at it. Text meant only for screen readers must be visually hidden with a CSS clip pattern (technique C7), not display:none or visibility:hidden, which hide it from everyone.',
};

/** Why a link has no usable purpose. */
export type LinkPurposeReason = 'hidden-text' | 'symbols' | 'generic-alone';

export interface LinkPurposeVerdict {
  reason: LinkPurposeReason;
  tier: Tier;
  /** The context the link has, if any (sentence, table headers, description or heading). */
  context: string;
}

const hasLettersOrDigits = (s: string) => /[\p{L}\p{N}]/u.test(s);

/**
 * Pure analysis for at/link-purpose-unclear (2.4.4). Understanding 2.4.4 accepts a link's purpose
 * from its text plus its programmatically determined context: the same sentence, paragraph, list
 * item or table cell, an associated table header cell, a description, or the heading before it
 * (H80). Text styled as a heading is not a heading and gives no context.
 *
 * - `hidden-text`: the visible name is generic or only symbols, and words that would complete it
 *   are hidden from everyone (a misuse of C7). `likely` with no context; `needs-review` with some.
 * - `symbols`: the name has no letters or digits. `likely` with no context; `needs-review` with some.
 * - `generic-alone`: a generic name with no context at all, not even a heading. `likely`. With any
 *   context there is no finding: whether that context is enough is the AI judge's call.
 *
 * Generic means on the phrase list for the link's language (`lang`), plus English; see
 * `isGenericLinkText` in `@clear-a11y/core`.
 *
 * `grouped` is true when at/link-text-generic already reports the link, so it isn't reported twice.
 */
export function judgeLinkPurpose(link: LinkInfo, grouped = false): LinkPurposeVerdict | null {
  if (grouped || !link.name.trim()) return null;
  const name = normalizeLinkText(link.name);
  const close = closeContext(link);
  const heading = normalizeLinkText(link.heading);
  const context = [close, heading].filter(Boolean).join(' | ');
  const tier: Tier = context ? 'needs-review' : 'likely';
  const generic = isGenericLinkText(name, link.lang);
  const vague = !name || generic;
  const hidden = (link.hiddenText ?? '').trim();
  if (
    vague &&
    link.nameFrom !== 'attribute' &&
    hasLettersOrDigits(hidden) &&
    !name.includes(normalizeLinkText(hidden))
  ) {
    return { reason: 'hidden-text', tier, context };
  }
  if (!name) return { reason: 'symbols', tier, context };
  if (generic && !context) {
    return { reason: 'generic-alone', tier: 'likely', context };
  }
  return null;
}
