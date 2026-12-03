import { ARIA_PATTERN_NAMES, MAX_LOOKUP_RESULTS, NON_CONFORMANCE_NOTICE } from './constants.js';
import {
  KnowledgeIndexSchema,
  type AriaPatternName,
  type DeepReadonly,
  type KnowledgeIndex,
  type RuleFilters,
  type RuleKnowledge,
  type RuleSummary,
  type WcagReference,
} from './schema.js';

const TOKEN = /\d+\.\d+\.\d+|[\p{L}\p{N}]+/gu;
const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
const tokens = (value: string) => normalize(value).match(TOKEN) ?? [];
const codePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const compareSc = (a: string, b: string) => {
  const aa = a.split('.').map(Number);
  const bb = b.split('.').map(Number);
  return aa[0]! - bb[0]! || aa[1]! - bb[1]! || aa[2]! - bb[2]!;
};
const layerOf = (engine: string) =>
  engine.startsWith('engine-')
    ? engine.slice(7)
    : engine.startsWith('ai-')
      ? 'ai'
      : engine.startsWith('persona-')
        ? 'persona'
        : engine.startsWith('repo-')
          ? 'repo'
          : engine;
const freeze = <T>(value: T): DeepReadonly<T> => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  }
  return value as DeepReadonly<T>;
};
const bounded = (value: string, max: number) =>
  value.length <= max ? value : `${value.slice(0, max - 1)}…`;
const proseOnly = (value: string) =>
  value.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '');
const hasAll = (haystack: string, needles: readonly string[]) => {
  const set = new Set(tokens(haystack));
  return needles.every((token) => set.has(token));
};

export class KnowledgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const summary = (r: RuleKnowledge): RuleSummary => ({
  id: r.id,
  engine: r.engine,
  layer: layerOf(r.engine),
  title: r.title,
  tier: r.tier,
  wcag: r.wcag,
  documentation: r.documentation,
  resourceUri: r.resourceUri,
});

export function createKnowledgeQueries(input: KnowledgeIndex) {
  const index = freeze(KnowledgeIndexSchema.parse(input));
  const ruleMap = new Map(index.rules.map((r) => [r.id, r]));
  const wcagMap = new Map(index.wcag.map((c) => [c.sc, c]));
  const patternMap = new Map(index.ariaPatterns.map((p) => [p.name, p]));
  const linked = (sc: string) =>
    index.rules
      .filter((r) => r.wcag.some((w) => w.sc === sc))
      .sort((a, b) => codePoint(a.id, b.id));
  const validateRuleId = (id: string) => {
    if (id.length < 1 || id.length > 128 || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)+$/.test(id))
      throw new KnowledgeError(
        'INVALID_RULE_ID',
        'Invalid ruleId: expected 1-128 characters in layer/name form.',
      );
  };

  return {
    getKnowledgeIndex: () => index,
    getRule: (id: string) => ruleMap.get(id),
    getWcag: (sc: string) => wcagMap.get(sc),
    explainRule(id: string) {
      validateRuleId(id);
      const rule = ruleMap.get(id);
      if (!rule)
        throw new KnowledgeError('RULE_NOT_FOUND', `Unknown ruleId "${bounded(id, 128)}".`);
      return freeze({ rule, notice: NON_CONFORMANCE_NOTICE });
    },
    lookupWcag(raw: string) {
      const query = raw.trim();
      if (!query || query.length > 120 || tokens(query).length === 0)
        throw new KnowledgeError(
          'INVALID_QUERY',
          'Invalid query: expected 1-120 characters containing letters, numbers, or an exact WCAG SC.',
        );
      if (/^\d+\.\d+\.\d+$/.test(query) && !wcagMap.has(query))
        throw new KnowledgeError(
          'WCAG_NOT_FOUND',
          `Unknown WCAG success criterion "${bounded(query, 120)}".`,
        );
      const needle = tokens(query);
      const nq = normalize(query);
      const ranked = index.wcag
        .map((criterion) => {
          const rules = linked(criterion.sc);
          const title = normalize(criterion.title);
          const rank =
            nq === criterion.sc
              ? 0
              : nq === title
                ? 1
                : title.startsWith(nq)
                  ? 2
                  : hasAll(`${criterion.sc} ${criterion.title}`, needle)
                    ? 3
                    : rules.some((r) =>
                          hasAll(`${r.id} ${r.title} ${r.description} ${r.fix.summary}`, needle),
                        )
                      ? 4
                      : rules.some((r) => hasAll(proseOnly(r.fix.text), needle))
                        ? 5
                        : -1;
          return {
            criterion,
            rules: rules.map(summary),
            resourceUri: `clear-a11y://wcag/${criterion.sc}`,
            status: criterion.removed ? ('removed' as const) : ('current' as const),
            rank,
          };
        })
        .filter((m) => m.rank >= 0)
        .sort((a, b) => a.rank - b.rank || compareSc(a.criterion.sc, b.criterion.sc))
        .slice(0, MAX_LOOKUP_RESULTS)
        .map(({ rank: _rank, ...m }) => m);
      if (!ranked.length)
        throw new KnowledgeError(
          'NO_WCAG_MATCHES',
          `No WCAG matches for "${bounded(query, 120)}".`,
        );
      return freeze({ query, matches: ranked, notice: NON_CONFORMANCE_NOTICE });
    },
    getAriaPattern(name: AriaPatternName) {
      const pattern = patternMap.get(name);
      if (!pattern)
        throw new KnowledgeError(
          'INVALID_PATTERN',
          `Unknown ARIA pattern "${bounded(String(name), 32)}". Supported: ${ARIA_PATTERN_NAMES.join(', ')}.`,
        );
      return freeze({ pattern, notice: NON_CONFORMANCE_NOTICE });
    },
    listRules(filters: RuleFilters) {
      if (filters.engine !== undefined && (!filters.engine || filters.engine.length > 64))
        throw new KnowledgeError(
          'INVALID_FILTER',
          'Invalid rule filter: engine must be 1-64 characters.',
        );
      if (filters.sc && !wcagMap.has(filters.sc))
        throw new KnowledgeError(
          'INVALID_FILTER',
          `Invalid rule filter: unknown WCAG success criterion "${bounded(filters.sc, 32)}".`,
        );
      const rules = index.rules
        .filter(
          (r) =>
            (!filters.engine || r.engine === filters.engine) &&
            (!filters.layer || layerOf(r.engine) === filters.layer) &&
            (!filters.sc || r.wcag.some((w) => w.sc === filters.sc)) &&
            (!filters.tier || r.tier === filters.tier),
        )
        .sort((a, b) => codePoint(a.id, b.id))
        .map(summary);
      if (!rules.length && Object.values(filters).some(Boolean))
        throw new KnowledgeError('NO_RULE_MATCHES', 'No rules match the supplied filters.');
      return freeze({
        filters: { ...filters },
        total: rules.length,
        rules,
        notice: NON_CONFORMANCE_NOTICE,
      });
    },
    guidanceForRule(ruleId: string, scs: readonly string[]) {
      const rule = ruleMap.get(ruleId) ?? null;
      const wcag = scs.map((sc) => wcagMap.get(sc)).filter((c): c is WcagReference => Boolean(c));
      return freeze({
        guidanceStatus: rule ? ('indexed' as const) : ('finding-only' as const),
        rule,
        guidance: rule?.fix ?? null,
        wcag,
        notice: NON_CONFORMANCE_NOTICE,
      });
    },
  };
}
