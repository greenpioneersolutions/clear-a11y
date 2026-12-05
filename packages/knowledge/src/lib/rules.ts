import type { Tier } from '@clear-a11y/core';
import { KNOWLEDGE } from './data.js';
import type { KnowledgeIndex, RuleEntry, RuleSource } from './types.js';

/**
 * Finds a rule by id. Accepts the full id ("keyboard/focus-not-visible", "static/image-alt",
 * "repo/jsx-a11y/alt-text"), a lint id without "repo/" ("jsx-a11y/alt-text"), or a unique last
 * segment ("focus-not-visible", "image-alt").
 */
export function findRule(id: string, index: KnowledgeIndex = KNOWLEDGE): RuleEntry | undefined {
  const q = id.trim().toLowerCase();
  if (!q) return undefined;
  const exact =
    index.rules.find((r) => r.id === q) ?? index.rules.find((r) => r.id === `repo/${q}`);
  if (exact) return exact;
  const bySuffix = index.rules.filter((r) => r.id.endsWith(`/${q}`));
  return bySuffix.length === 1 ? bySuffix[0] : undefined;
}

/** Rule ids that look like `query` (for "did you mean" messages). */
export function suggestRules(query: string, index: KnowledgeIndex = KNOWLEDGE, max = 5): string[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
  if (!words.length) return [];
  return index.rules
    .map((r) => {
      const hay = `${r.id} ${r.title}`.toLowerCase();
      return { id: r.id, score: words.filter((w) => hay.includes(w)).length };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, max)
    .map((s) => s.id);
}

export interface RuleFilter {
  /** Engine name ("engine-keyboard"), engine key or layer ("keyboard", "static", "repo", "ai"). */
  engine?: string;
  /** WCAG success criterion, e.g. "2.4.7". */
  wcag?: string;
  tier?: Tier;
  source?: RuleSource;
  /** Text in the id, title or description. */
  query?: string;
}

/** Rules matching every given filter, sorted by id. */
export function listRules(filter: RuleFilter = {}, index: KnowledgeIndex = KNOWLEDGE): RuleEntry[] {
  const engine = filter.engine?.trim().toLowerCase();
  const query = filter.query?.trim().toLowerCase();
  return index.rules.filter(
    (r) =>
      (!engine ||
        r.engine === engine ||
        r.engine === `engine-${engine}` ||
        r.layer === engine ||
        r.engineKey === engine) &&
      (!filter.wcag || r.wcag.includes(filter.wcag)) &&
      (!filter.tier || r.tier === filter.tier) &&
      (!filter.source || r.source === filter.source) &&
      (!query || `${r.id} ${r.title} ${r.description}`.toLowerCase().includes(query)),
  );
}
