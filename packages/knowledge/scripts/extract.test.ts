import { describe, expect, it } from 'vitest';
import { WCAG, type RuleMeta } from '@clear-a11y/core';
import { WIDGET_CONTRACT_KNOWLEDGE } from '@clear-a11y/engine-widgets';
import { buildKnowledgeIndex, parseRuleDocument, serializeKnowledgeIndex } from './lib/extract.js';

const valid = `---
id: keyboard/example
title: Example
engine: engine-keyboard
wcag: [2.1.1]
tier: violation
---
# Example
## How to fix
Use [native controls](https://example.test/ignore-search-url).

\`\`\`html
<button>Go</button>
\`\`\`
## Examples
- Barrier: [bad](../../../fixtures/site/bad.html)
- Correct pattern: [good](../../../fixtures/site/good.html)
`;

describe('rule document extraction', () => {
  it('extracts required metadata, prose, code, and categorized fixture links', () => {
    const doc = parseRuleDocument('docs/rules/keyboard/example.md', valid);
    expect(doc).toMatchObject({
      id: 'keyboard/example',
      title: 'Example',
      engine: 'engine-keyboard',
      wcag: ['2.1.1'],
      tier: 'violation',
    });
    expect(doc.fixText).toContain('Use [native controls]');
    expect(doc.code).toEqual([{ language: 'html', value: '<button>Go</button>\n' }]);
    expect(doc.fixtureTargets).toEqual({
      barrier: ['../../../fixtures/site/bad.html'],
      correctPattern: ['../../../fixtures/site/good.html'],
    });
  });

  it('rejects missing sections, malformed fences, and missing fixture categories', () => {
    expect(() => parseRuleDocument('x.md', valid.replace('## How to fix', '## Repair'))).toThrow(
      /How to fix/,
    );
    expect(() =>
      parseRuleDocument('x.md', valid.replace('\n```\n## Examples', '\n## Examples')),
    ).toThrow(/fence/);
    expect(() => parseRuleDocument('x.md', valid.replace(/- Correct pattern:.*\n/, ''))).toThrow(
      /Correct pattern/,
    );
  });

  it('rejects duplicate rule IDs and an unresolved repository-local link', () => {
    const rule: RuleMeta = {
      id: 'keyboard/example',
      engine: 'engine-keyboard',
      wcag: ['2.1.1'],
      tier: 'violation',
      title: 'Example',
      description: 'Example rule.',
      fix: 'Use a button.',
    };
    const inputs = {
      rules: [rule],
      docs: [{ path: 'docs/rules/keyboard/example.md', source: valid }],
      wcag: { '2.1.1': WCAG['2.1.1']! },
      coverage: { generatedAt: '2026-01-01T00:00:00.000Z', bySc: {} },
      widgets: {} as never,
      widgetKinds: [],
      fileExists: () => true,
      fixtureExists: () => true,
    } as const;
    expect(() => buildKnowledgeIndex({ ...inputs, rules: [rule, rule] })).toThrow(
      /duplicate rule id keyboard\/example/,
    );
    expect(() =>
      buildKnowledgeIndex({
        ...inputs,
        rules: [{ ...rule, wcag: ['9.9.9'] }],
        widgets: {
          ...WIDGET_CONTRACT_KNOWLEDGE,
          tabs: { ...WIDGET_CONTRACT_KNOWLEDGE.tabs, wcag: ['9.8.7'] },
        },
        widgetKinds: ['tabs'],
      }),
    ).toThrow(
      /RuleMeta keyboard\/example: unknown WCAG 9\.9\.9[\s\S]*widgets\/tabs: unknown WCAG 9\.8\.7/,
    );
    expect(() =>
      buildKnowledgeIndex({
        ...inputs,
        rules: [rule],
        docs: [
          {
            path: 'docs/rules/keyboard/example.md',
            source: valid.replace(
              '## Examples',
              'See [missing details](missing.md).\n\n## Examples',
            ),
          },
        ],
        fileExists: (path) => !path.endsWith('/missing.md'),
      }),
    ).toThrow(/unresolved local link docs\/rules\/keyboard\/missing\.md/);
  });

  it('serializes deterministic LF bytes with one trailing newline', () => {
    const bytes = serializeKnowledgeIndex({
      schemaVersion: 1,
      sources: {},
      rules: [],
      wcag: [],
      ariaPatterns: [],
    } as never);
    expect(bytes).toBe(JSON.stringify(JSON.parse(bytes), null, 2) + '\n');
    expect(bytes).not.toContain('\\r');
  });
});
