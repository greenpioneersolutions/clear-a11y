import axe from 'axe-core';
import { AXE_DISABLED_RULES, AXE_TAGS, wcagFromTags } from './map-axe.js';

/** One axe-core rule the static layer runs, as plain data (no Deque prose, just facts and a link). */
export interface AxeRuleInfo {
  /** axe rule id; findings use `static/<id>`. */
  id: string;
  /** WCAG success criteria from the rule's tags. */
  wcag: string[];
  /** Deque University page for the rule. */
  helpUrl: string;
}

/** The installed axe-core version. */
export const AXE_VERSION: string = axe.version;

/**
 * Every axe rule the static layer runs (tagged with a WCAG A/AA success criterion and not in
 * `AXE_DISABLED_RULES`), sorted by id.
 */
export function axeRuleCatalog(): AxeRuleInfo[] {
  return axe
    .getRules(AXE_TAGS)
    .filter((r) => !AXE_DISABLED_RULES.includes(r.ruleId))
    .map((r) => ({
      id: r.ruleId,
      wcag: wcagFromTags(r.tags),
      helpUrl: r.helpUrl.replace(/\?.*$/, ''),
    }))
    .filter((r) => r.wcag.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
}
