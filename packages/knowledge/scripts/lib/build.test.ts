import type { RuleMeta } from '@clear-a11y/core';
import {
  buildIndex,
  engineKeyOf,
  lintAnchor,
  lintRuleDocUrl,
  MAX_FIXTURE_CODE,
  plainText,
  repoFixturePairs,
  summaryOf,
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

  it('keeps the relationships of each contract, without the counterexamples', () => {
    const relationship = {
      kind: 'tab-controls-not-tabpanel',
      attributes: ['aria-controls'],
      on: 'role="tab"',
      pointsAt: ['tabpanel'],
      expect: 'The tab panel.',
      tier: 'likely' as const,
      example: '<div role="tabpanel"></div>',
      counterexample: '<div></div>',
    };
    const contracts = input().contracts.map((c) => ({
      ...c,
      ruleIds: ['keyboard/thing', 'widgets/widget-relationships'],
      relationships: [relationship],
    }));
    const { index, errors } = buildIndex(input({ contracts }));
    expect(errors).toEqual([
      'Keyboard contract tabs names unknown rule widgets/widget-relationships.',
    ]);
    const { counterexample: _counterexample, ...kept } = relationship;
    expect(index.patterns[0]?.relationships).toEqual([kept]);
    // A contract with no relationships gets an empty list.
    expect(buildIndex(input()).index.patterns[0]?.relationships).toEqual([]);
  });

  it('reports relationships listed without the rule that checks them', () => {
    const contracts = input().contracts.map((c) => ({
      ...c,
      relationships: [
        {
          kind: 'tab-controls-not-tabpanel',
          attributes: ['aria-controls'],
          on: 'role="tab"',
          pointsAt: ['tabpanel'],
          expect: 'The tab panel.',
          tier: 'likely' as const,
          example: '<div role="tabpanel"></div>',
        },
      ],
    }));
    expect(buildIndex(input({ contracts })).errors).toEqual([
      'Keyboard contract tabs lists relationships but not widgets/widget-relationships, the rule that checks them.',
    ]);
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
    // The runner's site pass runs when engine-at does.
    expect(engineKeyOf('runner')).toBe('at');
    expect(lintAnchor('jsx-a11y/alt-text')).toBe('jsx-a11y-alt-text');
    expect(new URL(lintRuleDocUrl('vuejs-accessibility/alt-text') ?? '').hostname).toBe(
      'vue-a11y.github.io',
    );
    expect(lintRuleDocUrl('svelte/a11y_autofocus')).toBe(
      'https://svelte.dev/docs/svelte/compiler-warnings#a11y_autofocus',
    );
    expect(lintRuleDocUrl('unknown')).toBeUndefined();
  });
});

const axePage = `---
axe: image-alt
title: Image without a text alternative
wcag: [1.1.1]
---

# Image without a text alternative

## What it catches

Images with no alt.

## Who it affects

Screen reader users.

## How to fix

Add an alt attribute.

## Correct pattern

\`\`\`html
<img src="shoe.png"
     alt="Blue running shoe">
\`\`\`

## Retest

\`clear-a11y retest report.json\`

## Examples

- Barrier: [\`img-missing-alt.html\`](../../../fixtures/site/static/img-missing-alt.html)
- Correct pattern: [\`image-alt-ok.html\`](../../../fixtures/site/static/image-alt-ok.html)

## Further reading

- [Deque University: image-alt](https://dequeuniversity.com/rules/axe/4.14/image-alt)
`;

const okFixture = '<main>\n  <img src="shoe.png" alt="Blue running shoe">\n</main>';

/** Input with an axe page; `page` and `files` override the page source and the fixture files. */
const withAxePage = (
  page = axePage,
  path = 'docs/rules/static/image-alt.md',
  files: Record<string, string> = { 'fixtures/site/static/image-alt-ok.html': okFixture },
  linked = ['image-alt', 'nope'],
) =>
  input({
    docs: [
      ...input().docs.filter((d) => d.path !== 'docs/rules/static/index.md'),
      {
        path: 'docs/rules/static/index.md',
        source: family('Static', linked.map((id) => `\n- [\`${id}\`](${id}.md)`).join('')),
      },
      { path, source: page },
    ],
    exists: (p) =>
      !p.startsWith('fixtures/site/static/') || p in files || p.endsWith('img-missing-alt.html'),
    readFile: (p) => files[p],
  });

describe('axe rule pages', () => {
  it('fills the axe entry from its page and keeps the Deque link', () => {
    const { index, errors } = buildIndex(withAxePage());
    expect(errors).toEqual([]);
    const axe = index.rules.find((r) => r.id === 'static/image-alt');
    expect(axe).toMatchObject({
      source: 'axe',
      title: 'Image without a text alternative',
      description: 'Images with no alt.',
      wcag: ['1.1.1'],
      fix: 'Add an alt attribute.',
      doc: {
        path: 'docs/rules/static/image-alt.md',
        url: 'https://docs/reference/rules/static/image-alt/',
        shared: false,
      },
      sections: {
        whatItCatches: 'Images with no alt.',
        whoItAffects: 'Screen reader users.',
        howToFix: 'Add an alt attribute.',
        retest: '`clear-a11y retest report.json`',
      },
      codeExamples: [{ lang: 'html', code: '<img src="shoe.png"\n     alt="Blue running shoe">' }],
      fixtures: [
        { path: 'fixtures/site/static/img-missing-alt.html', kind: 'barrier' },
        { path: 'fixtures/site/static/image-alt-ok.html', kind: 'ok' },
      ],
      links: [
        {
          label: 'Deque University: image-alt (axe-core 4.14.0)',
          url: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
        },
      ],
    });
    expect(axe?.sections.correctPattern).toContain('alt="Blue running shoe"');
    expect(axe?.sections.furtherReading).toContain('dequeuniversity.com/rules/axe/4.14/image-alt');
  });

  it('keeps the catalog facts and the Deque link for an axe rule without a page', () => {
    const { index, errors } = buildIndex(input());
    expect(errors).toEqual([]);
    const axe = index.rules.find((r) => r.id === 'static/image-alt');
    expect(axe).toMatchObject({
      title: 'axe-core rule image-alt',
      doc: { path: 'docs/rules/static/index.md', shared: true },
      sections: {},
      codeExamples: [],
      fixtures: [],
    });
    expect(axe?.fix).toContain('https://dequeuniversity.com/rules/axe/4.14/image-alt');
    expect(axe?.links[0]?.url).toBe('https://dequeuniversity.com/rules/axe/4.14/image-alt');
  });

  it('flags a page whose WCAG criteria an axe-core upgrade changed', () => {
    const { errors } = buildIndex(
      withAxePage(axePage.replace('wcag: [1.1.1]', 'wcag: [1.1.1, 4.1.2]')),
    );
    expect(errors).toEqual([
      expect.stringMatching(
        /^docs\/rules\/static\/image-alt\.md: the frontmatter lists WCAG 1\.1\.1, 4\.1\.2, but axe-core 4\.14\.0 tags "image-alt" with 1\.1\.1\. Update "wcag"/,
      ),
    ]);
  });

  it('flags a Deque link for another axe-core version, and a page without one', () => {
    const old = axePage.replace('axe/4.14/image-alt', 'axe/4.10/image-alt');
    expect(buildIndex(withAxePage(old)).errors).toEqual([
      expect.stringMatching(
        /^docs\/rules\/static\/image-alt\.md: "Further reading" links https:\/\/dequeuniversity\.com\/rules\/axe\/4\.10\/image-alt, but axe-core 4\.14\.0 documents "image-alt" at https:\/\/dequeuniversity\.com\/rules\/axe\/4\.14\/image-alt\. Update the link/,
      ),
    ]);
    const none = axePage.replace(
      /- \[Deque University: image-alt\]\(.*\)/,
      '- [Understanding 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html)',
    );
    expect(buildIndex(withAxePage(none)).errors).toEqual([
      expect.stringMatching(
        /image-alt\.md: "Further reading" has no link to the axe-core rule on Deque University\. Add https:\/\/dequeuniversity\.com\/rules\/axe\/4\.14\/image-alt\./,
      ),
    ]);
  });

  it('rejects an id the static layer does not run', () => {
    const { errors } = buildIndex(
      withAxePage(axePage.replace('axe: image-alt', 'axe: nope'), 'docs/rules/static/nope.md'),
    );
    expect(errors).toEqual([
      expect.stringMatching(
        /static\/nope\.md: axe-core 4\.14\.0 has no rule "nope".*axeRuleCatalog/,
      ),
    ]);
  });

  it('needs the axe key to match the file name, and no tier', () => {
    expect(
      buildIndex(withAxePage(axePage.replace('axe: image-alt', 'axe: link-name'))).errors,
    ).toEqual([expect.stringMatching(/"axe: link-name" must match the file name \(image-alt\)/)]);
    expect(
      buildIndex(withAxePage(axePage.replace('axe: image-alt', 'axe: image-alt\ntier: violation')))
        .errors,
    ).toEqual([expect.stringMatching(/have no "tier"/)]);
  });

  it('flags a page in docs/rules/static/ without the axe key, and the key anywhere else', () => {
    const { errors } = buildIndex(
      input({
        docs: [
          ...input().docs,
          { path: 'docs/rules/static/label.md', source: '# Label\n' },
          {
            path: 'docs/rules/static/own-rule.md',
            source: '---\nid: static/own-rule\n---\n# One of our own static rules\n',
          },
          { path: 'docs/rules/keyboard/axe.md', source: '---\naxe: label\n---\n# Label\n' },
        ],
      }),
    );
    expect(errors).toEqual([
      expect.stringMatching(/static\/label\.md: .*needs "axe: label"/),
      expect.stringMatching(/keyboard\/axe\.md has "axe".*docs\/rules\/static\/<axe-id>\.md/),
    ]);
  });

  it('needs the static overview page to link the page', () => {
    const { errors } = buildIndex(withAxePage(axePage, undefined, undefined, []));
    expect(errors).toEqual([
      expect.stringMatching(/index\.md does not link docs\/rules\/static\/image-alt\.md/),
    ]);
  });

  it('needs a code block under Correct pattern', () => {
    const page = axePage.replace(/```html\n<img[\s\S]*?```/, 'An image with alt text.');
    expect(buildIndex(withAxePage(page)).errors).toEqual([
      expect.stringMatching(/"Correct pattern" section has no code block/),
    ]);
  });

  it('needs every section and frontmatter field', () => {
    const page = axePage
      .replace('title: Image without a text alternative\n', '')
      .replace(/## Retest[\s\S]*?## Examples/, '## Examples');
    const { errors } = buildIndex(withAxePage(page));
    expect(errors).toEqual([
      expect.stringMatching(/frontmatter needs "title"/),
      expect.stringMatching(/has no "Retest" section/),
    ]);
  });

  it('needs a correct-pattern fixture that exists and contains the Correct pattern code', () => {
    expect(buildIndex(withAxePage(axePage, undefined, {})).errors).toEqual([
      expect.stringMatching(
        /fixture link fixtures\/site\/static\/image-alt-ok\.html does not exist/,
      ),
    ]);
    expect(buildIndex(withAxePage(axePage.replace(/- Correct pattern:.*\n/, ''))).errors).toEqual([
      expect.stringMatching(/links no correct-pattern fixture/),
    ]);
    expect(
      buildIndex(
        withAxePage(axePage, undefined, {
          'fixtures/site/static/image-alt-ok.html': '<img src="shoe.png" alt="Shoe">',
        }),
      ).errors,
    ).toEqual([
      expect.stringMatching(
        /code block 1 under "Correct pattern" is not in its correct-pattern fixture/,
      ),
    ]);
  });
});

describe('summaryOf', () => {
  it('gives the first prose paragraph as plain text', () => {
    expect(plainText('Use `alt` on **every** [image](https://x) and _say_ what it shows.')).toBe(
      'Use alt on every image and say what it shows.',
    );
    expect(summaryOf('```html\n<img>\n```\n\n- a list\n\nAdd `alt`.\n\nMore.')).toBe('Add alt.');
  });

  it('drops a closing sentence that only introduces a list', () => {
    expect(summaryOf('Pale text. axe compares the colors:\n\n- one\n- two')).toBe('Pale text.');
    expect(summaryOf('It checks:\n\n- one')).toBe('It checks.');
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
