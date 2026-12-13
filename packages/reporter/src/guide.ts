import type { Finding } from '@clear-a11y/core';
import {
  hasOwnPage,
  KNOWLEDGE,
  ruleGuide,
  type KnowledgeIndex,
  type RuleEntry,
} from '@clear-a11y/knowledge';

export interface GuideLink {
  label: string;
  url: string;
}

/** Where a report sends a reader to fix a finding, from the knowledge index. */
export interface FixGuide {
  /** The rule whose page this is. */
  ruleId: string;
  /** Our rule page, or the Deque University page of an axe rule we have no page for. */
  link: GuideLink;
  /** True when `link` is one of our rule pages. */
  ours: boolean;
  /**
   * Our page's fix summary, for an axe finding whose rule has a page of ours (or that merged with
   * one of our rules): shown instead of axe-core's one-line description.
   */
  fix?: string;
  /**
   * A merged finding (ADR 0005) whose guide is another rule's page: the finding's own rule, with
   * its page of ours (`ours`) or its Deque page.
   */
  merged?: { ruleId: string; link?: GuideLink; ours: boolean };
}

const dequeLink = (rule: RuleEntry): GuideLink | undefined => {
  const url = rule.links.find((l) => /^https:\/\/dequeuniversity\.com\//.test(l.url))?.url;
  return url ? { label: `axe-core rule ${rule.id.replace(/^static\//, '')}`, url } : undefined;
};

const pageLink = (rule: RuleEntry): GuideLink => ({ label: rule.title, url: rule.doc.url });

/**
 * The fix guide for a finding: our rule page when the rule (or, for a merged finding, one of our
 * rules that found the same barrier) has one, else the Deque page of an axe rule. Undefined for
 * rules with neither (repo lint and AI judges documented only on a shared page).
 */
export function fixGuideFor(
  finding: Pick<Finding, 'ruleId' | 'evidence'>,
  index: KnowledgeIndex = KNOWLEDGE,
): FixGuide | undefined {
  const guide = ruleGuide(finding, index);
  if (!guide) return undefined;
  const { rule, own } = guide;
  const ownIsAxe = own?.source === 'axe';
  const ownLink = own && (hasOwnPage(own) ? pageLink(own) : dequeLink(own));
  const merged = guide.merged
    ? {
        merged: {
          ruleId: finding.ruleId,
          ...(ownLink ? { link: ownLink } : {}),
          ours: own ? hasOwnPage(own) : false,
        },
      }
    : {};
  if (hasOwnPage(rule))
    return {
      ruleId: rule.id,
      link: pageLink(rule),
      ours: true,
      ...(ownIsAxe && rule.fix ? { fix: rule.fix } : {}),
      ...merged,
    };
  const deque = rule.source === 'axe' ? dequeLink(rule) : undefined;
  return deque ? { ruleId: rule.id, link: deque, ours: false, ...merged } : undefined;
}
