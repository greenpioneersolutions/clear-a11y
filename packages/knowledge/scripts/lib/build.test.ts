import type { RuleMeta } from '@clear-a11y/core';
import {
  buildIndex,
  engineKeyOf,
  lintAnchor,
  lintRuleDocUrl,
  MAX_FIXTURE_CODE,
  repoFixturePairs,
  type BuildInput,
} from './build.ts';

const rule: RuleMeta = {
  id: 'keyboard/thing',
  engine: 'engine-keyboard',
  wcag: ['2.4.7'],
  tier: 'violation',
  title: 'Thing',
  description: 'Catches the thing.',
  fix: 'Fix the thing.',
};

const ruleDoc = `---
id: keyboard/thing
wcag: [2.4.7]
tier: violation
---

# Thing

**Rule:** \`keyboard/thing\`

## What it catches

The thing. See [other](../keyboard/other.md).

## Who it affects

Keyboard users.

## Tier

Always \`violation\`.

## How to fix

\`\`\`html
<button>ok</button>
\`\`\`

## Examples

- Barrier: [\`thing.html\`](../../../fixtures/site/keyboard/thing.html)
- Correct pattern: [\`thing-ok.html\`](../../../fixtures/site/keyboard/thing-ok.html)
`;

const family = (title: string, extra = '') =>
  `---\nengine: x\n---\n\n# ${title}\n\nOverview of ${title}.\n${extra}\n`;

const input = (over: Partial<BuildInput> = {}): BuildInput => ({
  rules: [rule],
  aiRules: [
    {
      ...rule,
      id: 'ai/alt-text',
      engine: 'ai-alt-text',
      tier: 'likely',
      title: 'Alt',
      wcag: ['1.1.1'],
    },
  ],
  docs: [
    { path: 'docs/rules/keyboard/thing.md', source: ruleDoc },
    { path: 'docs/rules/keyboard/other.md', source: '# Other\n' },
    { path: 'docs/rules/static/index.md', source: family('Static') },
    { path: 'docs/rules/repo/index.md', source: family('Repo') },
    {
      path: 'docs/rules/ai/judges.md',
      source: family(
        'AI judges',
        '\n| Rule | WCAG | Candidates | Runs in |\n| --- | --- | --- | --- |\n| `ai/alt-text` | 1.1.1 | Images with alt. | default |\n\n## Who they help\n\nScreen reader users.\n',
      ),
    },
  ],
  lintRules: [
    {
      id: 'jsx-a11y/alt-text',
      title: 'Image has no text alternative',
      wcag: ['1.1.1'],
      tier: 'likely',
      upgradesToViolation: true,
      message: 'No alt.',
      fix: 'Add alt.',
    },
  ],
  axeRules: [
    {
      id: 'image-alt',
      wcag: ['1.1.1'],
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
    },
  ],
  axeVersion: '4.14.0',
  contracts: [
    {
      kind: 'tabs',
      title: 'Tabs',
      roles: ['tablist'],
      apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/tabs/',
      ruleIds: ['keyboard/thing'],
      checks: [{ keys: ['ArrowRight'], expect: 'Moves focus to the next tab.' }],
    },
  ],
  bench: {
    label: 'final',
    generatedAt: '2026-11-01T00:00:00.000Z',
    pages: 3,
    recall: 0.9,
    violation: { precision: 1 },
    bySc: { '2.4.7': { expected: 2, matched: 2, recall: 1 } },
    repo: { bySc: { '1.1.1': { expected: 1, matched: 1, recall: 1 } } },
  },
  docsUrl: 'https://docs/',
  repoUrl: 'https://repo/blob/main/',
  exists: () => true,
  isSc: (sc) => ['1.1.1', '2.4.7'].includes(sc),
  ...over,
});

describe('buildIndex', () => {
  it('joins rule metadata with its doc page sections, code and fixtures', () => {
    const { index, errors } = buildIndex(input());
    expect(errors).toEqual([]);
    const e = index.rules.find((r) => r.id === 'keyboard/thing');
    expect(e).toMatchObject({
      source: 'engine',
      layer: 'keyboard',
      engineKey: 'keyboard',
      doc: {
        path: 'docs/rules/keyboard/thing.md',
        url: 'https://docs/reference/rules/keyboard/thing/',
        shared: false,
      },
      codeExamples: [{ lang: 'html', code: '<button>ok</button>' }],
    });
    expect(e?.sections.whatItCatches).toContain(
      '[other](https://docs/reference/rules/keyboard/other/)',
    );
    expect(e?.sections.whoItAffects).toBe('Keyboard users.');
    expect(e?.sections.tiers).toBe('Always `violation`.');
    expect(e?.fixtures.map((f) => [f.kind, f.path])).toEqual([
      ['barrier', 'fixtures/site/keyboard/thing.html'],
      ['ok', 'fixtures/site/keyboard/thing-ok.html'],
    ]);
  });

  it('adds AI, axe and lint rules under their shared family pages', () => {
    const { index } = buildIndex(input());
    expect(index.rules.map((r) => `${r.source}:${r.id}`)).toEqual([
      'ai:ai/alt-text',
      'engine:keyboard/thing',
      'lint:repo/jsx-a11y/alt-text',
      'axe:static/image-alt',
    ]);
    const ai = index.rules.find((r) => r.id === 'ai/alt-text');
    expect(ai?.sections.whatItCatches).toBe('Candidates: Images with alt.');
    expect(ai?.tierNote).toMatch(/never violation/);
    const axe = index.rules.find((r) => r.id === 'static/image-alt');
    expect(axe?.links[0]?.url).toBe('https://dequeuniversity.com/rules/axe/4.14/image-alt');
    const lint = index.rules.find((r) => r.id === 'repo/jsx-a11y/alt-text');
    expect(lint).toMatchObject({ engineKey: null, tierNote: expect.stringMatching(/unambiguous/) });
    expect(lint?.doc.url).toBe('https://docs/reference/rules/repo/lint-rules/#jsx-a11y-alt-text');
    expect(index.families.map((f) => f.id)).toEqual(['ai', 'repo', 'static']);
  });

  it('indexes an AI rule once, from its own page when it has one', () => {
    const ai = input().aiRules[0] as RuleMeta;
    const ownPage = `---\nid: ai/alt-text\nwcag: [1.1.1]\ntier: likely\n---\n\n# Alt\n\n## What it catches\n\nAlt text that misses the point.\n\n## How to fix\n\n\`\`\`html\n<img alt="Team photo">\n\`\`\`\n\n## Examples\n\n- Barrier: [\`alt.html\`](../../../fixtures/site/ai/alt.html)\n`;
    const judges = input().docs.find((d) => d.path === 'docs/rules/ai/judges.md');
    const { index, errors } = buildIndex(
      input({
        // The runner's allRules() lists AI rules too.
        rules: [rule, ai],
        docs: [
          ...input().docs.filter((d) => d.path !== judges?.path),
          {
            path: 'docs/rules/ai/judges.md',
            source: `${judges?.source}\n## Examples\n\n- Correct pattern: [\`ok.html\`](../../../fixtures/site/ai/ok.html)\n`,
          },
          { path: 'docs/rules/ai/alt-text.md', source: ownPage },
        ],
      }),
    );
    expect(errors).toEqual([]);
    const entries = index.rules.filter((r) => r.id === 'ai/alt-text');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      source: 'ai',
      doc: { path: 'docs/rules/ai/alt-text.md', shared: false },
      sections: { whatItCatches: 'Alt text that misses the point.' },
      codeExamples: [{ lang: 'html', code: '<img alt="Team photo">' }],
    });
    // Its own barrier page, plus the shared correct pattern because it links none of its own.
    expect(entries[0]?.fixtures.map((f) => [f.kind, f.path])).toEqual([
      ['barrier', 'fixtures/site/ai/alt.html'],
      ['ok', 'fixtures/site/ai/ok.html'],
    ]);
  });

  it('keeps keyboard contracts and benchmark coverage', () => {
    const { index } = buildIndex(input());
    expect(index.patterns[0]).toMatchObject({ kind: 'tabs', wcag: ['2.4.7'] });
    expect(index.coverage).toMatchObject({
      label: 'final',
      recall: 0.9,
      violationPrecision: 1,
      bySc: { '2.4.7': { matched: 2 } },
      repoBySc: { '1.1.1': { matched: 1 } },
    });
  });

  it('labels the coverage "latest" when the benchmark ran without --label', () => {
    const { label: _label, ...bench } = input().bench;
    const { index, errors } = buildIndex(input({ bench }));
    expect(errors).toEqual([]);
    expect(index.coverage.label).toBe('latest');
  });

  it('reports drift: missing docs, unknown SCs, missing fixtures, orphan docs and unknown contract rules', () => {
    const { errors } = buildIndex(
      input({
        rules: [rule, { ...rule, id: 'keyboard/undocumented', wcag: ['9.9.9'] }],
        docs: [
          ...input().docs,
          { path: 'docs/rules/keyboard/orphan.md', source: '---\ntier: likely\n---\n# Orphan\n' },
        ],
        contracts: input().contracts.map((c) => ({ ...c, ruleIds: ['widgets/nope'] })),
        exists: (p) => !p.endsWith('thing-ok.html'),
      }),
    );
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/keyboard\/undocumented has no documentation page/),
        expect.stringMatching(/references WCAG 9\.9\.9/),
        expect.stringMatching(
          /fixture link fixtures\/site\/keyboard\/thing-ok\.html does not exist/,
        ),
        expect.stringMatching(/orphan\.md documents a rule, but no registered rule/),
        expect.stringMatching(/names unknown rule widgets\/nope/),
      ]),
    );
  });

  it('maps engines to scan keys and lint rules to their docs', () => {
    expect(engineKeyOf('engine-visual')).toBe('visual');
    expect(engineKeyOf('persona-keyboard')).toBe('personas');
    expect(engineKeyOf('repo-eslint')).toBeNull();
    expect(lintAnchor('jsx-a11y/alt-text')).toBe('jsx-a11y-alt-text');
    expect(new URL(lintRuleDocUrl('vuejs-accessibility/alt-text') ?? '').hostname).toBe(
      'vue-a11y.github.io',
    );
    expect(lintRuleDocUrl('unknown')).toBeUndefined();
  });
});

describe('repo fixtures', () => {
  it('pairs a sample-repo barrier file with its Ok file when it is a correct file', () => {
    expect(
      repoFixturePairs([
        {
          repo: 'shop',
          correctFiles: ['src/CardOk.tsx'],
          issues: [
            { file: 'src/Card.tsx', rule: 'jsx-a11y/alt-text' },
            { file: 'src/Form.tsx', rule: 'jsx-a11y/no-autofocus' },
            { file: 'src/Other.tsx' },
          ],
        },
      ]),
    ).toEqual([
      {
        rule: 'jsx-a11y/alt-text',
        barrier: 'fixtures/repos/shop/src/Card.tsx',
        ok: 'fixtures/repos/shop/src/CardOk.tsx',
      },
      { rule: 'jsx-a11y/no-autofocus', barrier: 'fixtures/repos/shop/src/Form.tsx' },
    ]);
  });

  it('links them on the lint rule, embeds small correct files and checks they exist', () => {
    const repoFixtures = [
      {
        rule: 'jsx-a11y/alt-text',
        barrier: 'fixtures/repos/shop/src/Card.tsx',
        ok: { path: 'fixtures/repos/shop/src/CardOk.tsx', code: '<img alt="Red shoe" />' },
      },
      {
        rule: 'jsx-a11y/alt-text',
        barrier: 'fixtures/repos/shop/src/Big.tsx',
        ok: { path: 'fixtures/repos/shop/src/BigOk.tsx', code: 'x'.repeat(MAX_FIXTURE_CODE + 1) },
      },
    ];
    const { index, errors } = buildIndex(input({ repoFixtures }));
    const alt = index.rules.find((r) => r.id === 'repo/jsx-a11y/alt-text');
    expect(alt?.fixtures.map((f) => [f.kind, f.path, f.code])).toEqual([
      ['barrier', 'fixtures/repos/shop/src/Card.tsx', undefined],
      ['barrier', 'fixtures/repos/shop/src/Big.tsx', undefined],
      ['ok', 'fixtures/repos/shop/src/CardOk.tsx', '<img alt="Red shoe" />'],
      ['ok', 'fixtures/repos/shop/src/BigOk.tsx', undefined],
    ]);
    expect(errors).toEqual([]);
    const missing = buildIndex(input({ repoFixtures, exists: () => false }));
    expect(missing.errors.some((e) => e.includes('fixtures/repos/shop/src/CardOk.tsx'))).toBe(true);
  });
});
