import { describe, expect, it } from 'vitest';
import { NON_CONFORMANCE_NOTICE } from './constants.js';
import type { KnowledgeIndex, RuleKnowledge } from './schema.js';
import { createKnowledgeQueries, KnowledgeError } from './query.js';

const coverage = {
  status: 'not-measured' as const,
  source: 'bench-results/latest.json' as const,
  generatedAt: '2026-01-01T00:00:00.000Z',
};
const wcag = (sc: string, title: string) => ({
  sc,
  title,
  level: 'A' as const,
  principle: 'Operable' as const,
  version: '2.0' as const,
  link: `https://www.w3.org/WAI/WCAG22/Understanding/${title.toLowerCase().replaceAll(' ', '-')}.html`,
  fixtureCoverage: coverage,
});
const criterion211 = wcag('2.1.1', 'Keyboard');
const criterion243 = wcag('2.4.3', 'Focus Order');
const index: KnowledgeIndex = {
  schemaVersion: 1,
  sources: {
    rules: 'packages/runner/src/rules.ts#allRules',
    docs: 'docs/rules',
    wcag: 'packages/core/src/wcag.ts',
    fixtureCoverage: 'bench-results/latest.json',
    ariaPatterns: 'packages/engines/widgets/src/lib/contracts',
  },
  wcag: [criterion211, criterion243],
  rules: [
    {
      id: 'keyboard/focus-order',
      engine: 'engine-keyboard',
      title: 'Focus order',
      description: 'Detects backward focus',
      tier: 'likely',
      wcag: [criterion243],
      fix: { summary: 'Use DOM order', text: 'Restore a logical document sequence.', code: [] },
      fixtures: {
        barrier: [
          {
            path: 'fixtures/site/a.html',
            url: 'https://github.com/greenpioneersolutions/clear-a11y/blob/main/fixtures/site/a.html',
          },
        ],
        correctPattern: [
          {
            path: 'fixtures/site/a-ok.html',
            url: 'https://github.com/greenpioneersolutions/clear-a11y/blob/main/fixtures/site/a-ok.html',
          },
        ],
      },
      documentation: {
        path: 'docs/rules/keyboard/focus-order.md',
        url: 'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/keyboard/focus-order/',
      },
      resourceUri: 'clear-a11y://rules/keyboard%2Ffocus-order',
    },
    {
      id: 'widgets/menu',
      engine: 'engine-widgets',
      title: 'Menu keys',
      description: 'Keyboard menu behavior',
      tier: 'violation',
      wcag: [criterion211],
      fix: { summary: 'Implement keys', text: 'Use roving focus. ObscureDocOnlyTerm.', code: [] },
      fixtures: {
        barrier: [
          {
            path: 'fixtures/site/m.html',
            url: 'https://github.com/greenpioneersolutions/clear-a11y/blob/main/fixtures/site/m.html',
          },
        ],
        correctPattern: [
          {
            path: 'fixtures/site/m-ok.html',
            url: 'https://github.com/greenpioneersolutions/clear-a11y/blob/main/fixtures/site/m-ok.html',
          },
        ],
      },
      documentation: {
        path: 'docs/rules/widgets/menu.md',
        url: 'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/widgets/menu/',
      },
      resourceUri: 'clear-a11y://rules/widgets%2Fmenu',
    },
  ],
  ariaPatterns: [
    {
      name: 'menu-button',
      title: 'Menu button',
      summary: 'Checks opening.',
      interactions: [{ action: 'Enter', expected: 'Menu opens' }],
      relatedRuleIds: ['widgets/menu'],
      wcag: [criterion211],
      apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/',
    },
  ],
};

describe('knowledge queries', () => {
  const api = createKnowledgeQueries(index);

  it('returns exact rule, WCAG, and ARIA records with the fixed notice', () => {
    expect(api.explainRule('widgets/menu')).toEqual({
      rule: index.rules[1],
      notice: NON_CONFORMANCE_NOTICE,
    });
    expect(api.lookupWcag('2.1.1').matches[0]?.criterion).toEqual(criterion211);
    expect(api.getAriaPattern('menu-button').pattern).toEqual(index.ariaPatterns[0]);
  });

  it('uses literal fixed-token search including doc-only fix prose', () => {
    expect(api.lookupWcag('keyboard').matches.map((m) => m.criterion.sc)).toEqual([
      '2.1.1',
      '2.4.3',
    ]);
    expect(api.lookupWcag('ObscureDocOnlyTerm').matches.map((m) => m.criterion.sc)).toEqual([
      '2.1.1',
    ]);
    expect(() => api.lookupWcag('/.*/')).toThrow(KnowledgeError);
  });

  it('ANDs filters and sorts summaries by rule id', () => {
    expect(
      api
        .listRules({ engine: 'engine-widgets', sc: '2.1.1', tier: 'violation' })
        .rules.map((r) => r.id),
    ).toEqual(['widgets/menu']);
    expect(api.listRules({}).rules.map((r) => r.id)).toEqual([
      'keyboard/focus-order',
      'widgets/menu',
    ]);
    expect(() => api.listRules({ engine: 'missing' })).toThrow(/No rules match/);
  });

  it('bounds identifiers and freezes shared data', () => {
    expect(() => api.explainRule('x'.repeat(129))).toThrow(/1-128/);
    expect(() => api.explainRule('widgets/unknown')).toThrow(/Unknown ruleId/);
    expect(Object.isFrozen(api.getKnowledgeIndex())).toBe(true);
    expect(Object.isFrozen(api.getKnowledgeIndex().rules)).toBe(true);
  });

  it('rejects duplicate keys at the runtime validation boundary', () => {
    expect(() =>
      createKnowledgeQueries({ ...index, rules: [...index.rules, index.rules[0]!] }),
    ).toThrow(/duplicate rules key/);
  });
});
// Compiled by the knowledge typecheck. The function is deliberately never invoked.
export function assertReadonlyTypes(
  index: KnowledgeIndex,
  rule: RuleKnowledge,
  api: ReturnType<typeof createKnowledgeQueries>,
) {
  // @ts-expect-error exported index arrays are readonly
  index.rules.push(rule);
  // @ts-expect-error nested rule arrays are readonly
  rule.wcag.pop();
  const block = rule.fix.code[0];
  if (block) {
    // @ts-expect-error nested result objects are readonly
    block.value = 'replacement';
  }
  // @ts-expect-error query results expose readonly nested arrays
  api.explainRule(rule.id).rule.fix.code.pop();
  // @ts-expect-error WCAG lookup results expose readonly arrays at every level
  api.lookupWcag('2.4.3').matches[0]?.rules.pop();
}
