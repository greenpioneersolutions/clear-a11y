import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createFinding, ScanResultSchema, type Finding } from '@clear-a11y/core';
import { fixturesReposDir } from '@clear-a11y/test-utils';
import { loadDesignTokens, mapFindingsToSource, scanRepo } from '../src/index.js';

interface Expected {
  correctFiles: string[];
  issues: Array<{ id: string; file: string; line: number; rule: string; wcag: string[] }>;
}

const repoDir = (name: string) => join(fixturesReposDir(), name);
const expectedOf = async (name: string): Promise<Expected> =>
  JSON.parse(await readFile(join(repoDir(name), 'expected.json'), 'utf-8')) as Expected;

const matches = (f: Finding, issue: Expected['issues'][number]) =>
  f.source?.file === issue.file &&
  Math.abs(f.source.line - issue.line) <= 2 &&
  f.wcag.some((sc) => issue.wcag.includes(sc));

describe.each(['react-sample', 'vue-sample', 'svelte-sample'])('scanRepo(%s)', (name) => {
  it('reports every seeded issue at its file and line, and nothing in correct files', async () => {
    const { result, notices, lintTruncated } = await scanRepo({
      path: repoDir(name),
      toolVersion: '0.0.0-test',
    });
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    expect(lintTruncated).toBe(false);
    expect(result.targets).toEqual([`repo:${repoDir(name)}`]);
    expect(notices).toEqual([]);
    expect(result.errors).toEqual([]);
    const expected = await expectedOf(name);
    for (const issue of expected.issues) {
      const hit = result.findings.find((f) => matches(f, issue));
      expect(hit, `${issue.id} not found`).toBeDefined();
      expect(
        result.findings.some((f) => f.ruleId === `repo/${issue.rule}` && matches(f, issue)),
      ).toBe(true);
    }
    for (const file of expected.correctFiles)
      expect(
        result.findings.filter((f) => f.source?.file === file),
        `findings in correct-pattern file ${file}`,
      ).toEqual([]);
    // Every violation matches an expected issue (precision of violation = 1 on the fixture).
    for (const f of result.findings.filter((x) => x.tier === 'violation'))
      expect(
        expected.issues.some((i) => matches(f, i)),
        `${f.ruleId} ${f.source?.file}`,
      ).toBe(true);
    for (const f of result.findings) {
      expect(f.page).toEqual({ url: `repo:${f.source?.file}`, state: 'source', viewport: 'none' });
      expect(f.engine).toBe('repo-eslint');
    }
  });
});

describe('scanRepo(route-titles-sample)', () => {
  it('asks about exactly the seeded routes with no page title, and nothing else', async () => {
    const { result } = await scanRepo({ path: repoDir('route-titles-sample') });
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    const expected = await expectedOf('route-titles-sample');
    const titles = result.findings.filter(
      (f) => f.ruleId === 'repo/page-title/route-title-missing',
    );
    for (const issue of expected.issues)
      expect(
        titles.some((f) => matches(f, issue)),
        `${issue.id} not found`,
      ).toBe(true);
    expect(titles).toHaveLength(expected.issues.length);
    for (const f of titles) {
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/\?$/);
    }
    // No other rule fires on the sample, and nothing lands in a correct-pattern file.
    for (const f of result.findings)
      expect(
        expected.issues.some((i) => matches(f, i)),
        `${f.ruleId} ${f.source?.file}:${f.source?.line}`,
      ).toBe(true);
    for (const file of expected.correctFiles)
      expect(result.findings.filter((f) => f.source?.file === file)).toEqual([]);
    // Route files that the lint layer doesn't read (.ts route tables) are listed as scanned.
    expect(result.pages.map((p) => p.url)).toContain(
      'repo:apps/angular-shop/src/app/app.routes.ts',
    );
  });
});

describe('scanRepo(i18n-sample)', () => {
  it('reports exactly the seeded page-language and default-title issues, and nothing else', async () => {
    const { result } = await scanRepo({ path: repoDir('i18n-sample') });
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    const expected = await expectedOf('i18n-sample');
    for (const issue of expected.issues)
      expect(
        result.findings.some((f) => f.ruleId === `repo/${issue.rule}` && matches(f, issue)),
        `${issue.id} not found`,
      ).toBe(true);
    // No other finding anywhere in the sample, and none in a correct-pattern file.
    for (const f of result.findings)
      expect(
        expected.issues.some((i) => matches(f, i)),
        `${f.ruleId} ${f.source?.file}:${f.source?.line}`,
      ).toBe(true);
    for (const file of expected.correctFiles)
      expect(result.findings.filter((f) => f.source?.file === file)).toEqual([]);
    // A fixed lang in a translated app is a question; the Nuxt and template checks stay likely.
    for (const f of result.findings) {
      if (f.ruleId === 'repo/page-language/html-lang-hard-coded') {
        expect(f.tier).toBe('needs-review');
        expect(f.question).toMatch(/\?$/);
      } else expect(f.tier).toBe('likely');
    }
  });
});

describe('scanRepo(context-images-sample)', () => {
  it('reports exactly the seeded changes of context and images of text, and nothing else', async () => {
    const { result } = await scanRepo({ path: repoDir('context-images-sample') });
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    const expected = await expectedOf('context-images-sample');
    for (const issue of expected.issues)
      expect(
        result.findings.some((f) => f.ruleId === `repo/${issue.rule}` && matches(f, issue)),
        `${issue.id} not found`,
      ).toBe(true);
    // No other finding anywhere in the sample, and none in a correct-pattern file.
    for (const f of result.findings)
      expect(
        expected.issues.some((i) => matches(f, i)),
        `${f.ruleId} ${f.source?.file}:${f.source?.line}`,
      ).toBe(true);
    for (const file of expected.correctFiles)
      expect(result.findings.filter((f) => f.source?.file === file)).toEqual([]);
    // A change on focus is likely (3.2.1 has no warning exception); the others are questions.
    for (const f of result.findings) {
      if (f.ruleId === 'repo/context-change/on-focus') expect(f.tier).toBe('likely');
      else {
        expect(f.tier).toBe('needs-review');
        expect(f.question).toMatch(/\?$/);
      }
    }
    // The SVG signal read the words from the repo's own SVG files.
    expect(
      result.findings
        .filter((f) => f.evidence.data?.['signal'] === 'svg-text')
        .map((f) => f.evidence.data?.['words'])
        .sort(),
    ).toEqual(['Free returns, always', 'Winter sale: 30% off']);
  });
});

describe('scanRepo(forms-sample)', () => {
  it('reports the seeded input-purpose issues in field components and inline Angular templates, and nothing else', async () => {
    const { result } = await scanRepo({ path: repoDir('forms-sample') });
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    const expected = await expectedOf('forms-sample');
    for (const issue of expected.issues)
      expect(
        result.findings.some((f) => f.ruleId === `repo/${issue.rule}` && matches(f, issue)),
        `${issue.id} not found`,
      ).toBe(true);
    // No other finding anywhere in the sample, and none in a correct-pattern file.
    for (const f of result.findings)
      expect(
        expected.issues.some((i) => matches(f, i)),
        `${f.ruleId} ${f.source?.file}:${f.source?.line}`,
      ).toBe(true);
    for (const file of expected.correctFiles)
      expect(result.findings.filter((f) => f.source?.file === file)).toEqual([]);
    // The fix is written the way each source writes the attribute.
    const fixes = result.findings.map((f) => [f.source?.file.split('/').pop(), f.fix]);
    expect(fixes).toContainEqual(['CheckoutForm.tsx', 'Add autoComplete="email" to this field.']);
    expect(fixes).toContainEqual([
      'signup.component.ts',
      'Add autocomplete="email" to this field.',
    ]);
    for (const f of result.findings) expect(f.tier).toBe('likely');
  });
});

describe('repo safety', () => {
  it("never loads the scanned repo's eslint.config.js (it throws when executed)", async () => {
    const g = globalThis as { __clearA11yLoadedRepoEslintConfig?: boolean };
    delete g.__clearA11yLoadedRepoEslintConfig;
    const { result } = await scanRepo({
      path: repoDir('react-sample'),
      // Even when the root (which holds eslint.config.js) is the source folder.
      repo: { include: ['.'] },
    });
    expect(g.__clearA11yLoadedRepoEslintConfig).toBeUndefined();
    expect(result.findings.length).toBeGreaterThan(0);
    // The config file itself is only read as text and linted: no findings, no execution.
    expect(result.findings.some((f) => f.source?.file === 'eslint.config.js')).toBe(false);
  });

  it("never loads the scanned repo's svelte.config.js (it throws when executed)", async () => {
    const g = globalThis as { __clearA11yLoadedRepoSvelteConfig?: boolean };
    delete g.__clearA11yLoadedRepoSvelteConfig;
    const { result } = await scanRepo({ path: repoDir('svelte-sample') });
    expect(g.__clearA11yLoadedRepoSvelteConfig).toBeUndefined();
    expect(result.findings.some((f) => f.ruleId.startsWith('repo/svelte/'))).toBe(true);
  });

  it('rejects include paths that leave the repo', async () => {
    await expect(
      scanRepo({ path: repoDir('react-sample'), repo: { include: ['../vue-sample'] } }),
    ).rejects.toThrow(/inside the repo/);
  });
});

describe('lint truncation', () => {
  it('is set when repo.maxFiles cuts the file list', async () => {
    const { lintTruncated, notices } = await scanRepo({
      path: repoDir('react-sample'),
      repo: { maxFiles: 1 },
    });
    expect(lintTruncated).toBe(true);
    expect(notices.some((n) => n.includes('repo.maxFiles'))).toBe(true);
  });

  it('is set when files over repo.maxFileBytes are skipped', async () => {
    const { lintTruncated, notices } = await scanRepo({
      path: repoDir('react-sample'),
      repo: { maxFileBytes: 1 },
    });
    expect(lintTruncated).toBe(true);
    expect(notices.some((n) => n.includes('bytes were skipped'))).toBe(true);
  });
});

describe('mapFindingsToSource on the React sample', () => {
  const runtime = (selector: string, html?: string): Finding =>
    createFinding({
      ruleId: 'static/label',
      wcag: ['1.3.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://localhost:5173/' },
      target: { selector },
      evidence: html ? { html } : {},
      message: 'Form field has no label.',
    });

  it('maps unique ids and test ids, and leaves ambiguous ones without a source', async () => {
    const [email, actions, closeLink, attr] = await mapFindingsToSource(
      [
        runtime('#signup-email'),
        runtime('nav', '<nav aria-label="Dialog actions" data-testid="dialog-actions">'),
        runtime('a.icon-button', '<a class="icon-button">Close</a>'),
        runtime('img', '<img data-source-file="src/components/Banner.tsx" data-source-line="7">'),
      ],
      repoDir('react-sample'),
    );
    expect(email?.source).toEqual({ file: 'src/components/SignupForm.tsx', line: 6 });
    expect(actions?.source).toEqual({ file: 'src/App.tsx', line: 14 });
    // "icon-button" is used in four places: a candidate list, never a guessed location.
    expect(closeLink?.source).toBeUndefined();
    expect(attr?.source).toEqual({ file: 'src/components/Banner.tsx', line: 7 });
  });
});

describe('design tokens on the design-tokens sample', () => {
  const root = repoDir('design-tokens-sample');
  const contrast = (
    ruleId: string,
    data: Record<string, unknown>,
    message = 'Text has too little contrast.',
  ): Finding =>
    createFinding({
      ruleId,
      wcag: ['1.4.3'],
      tier: 'violation',
      confidence: 0.95,
      engine: ruleId.startsWith('static/') ? 'engine-static' : 'engine-visual',
      page: { url: 'http://127.0.0.1:5173/' },
      target: { selector: '.note' },
      message,
      fix: 'Change the color.',
      evidence: { data },
    });
  const axe = (fg: string) =>
    contrast(
      'static/color-contrast',
      { axeRule: 'color-contrast', suggestedColor: '#767676', suggestedRatio: 4.54 },
      `Elements must meet minimum color contrast ratio thresholds: Element has insufficient color contrast of 4.47 (foreground color: ${fg}, background color: #ffffff, font size: 12.0pt (16px), font weight: normal). Expected contrast ratio of 4.5:1`,
    );
  const tokensOf = (f: Finding | undefined) =>
    (
      f?.evidence.data?.['designTokens'] as {
        tokens: { name: string; file: string; line: number }[];
      }
    )?.tokens.map((t) => `${t.name} ${t.file}:${t.line}`);

  it('reads CSS, Sass, a Vue style block and a W3C tokens file, skipping non-color tokens', async () => {
    const index = await loadDesignTokens(root);
    expect(index.truncated).toBe(false);
    expect(index.byColor.get('#777777')?.map((t) => `${t.name} ${t.file}:${t.line}`)).toEqual([
      '$text-faint src/styles/_legacy.scss:2',
      '$border-soft src/styles/_legacy.scss:4',
      '--gray-500 src/styles/tokens.css:5',
      '--color-text-muted src/styles/tokens.css:10',
      '--color-caption src/styles/tokens.css:11',
      'color.gray.500 tokens/color.tokens.json:5',
      'color.text.subtle tokens/color.tokens.json:9',
    ]);
    expect(index.byName.get('--badge-fg')?.[0]).toMatchObject({
      file: 'src/components/Badge.vue',
      line: 7,
      colors: ['#6e6e6e'],
    });
    // Strings are not definitions, and a dimension token is not a color token.
    expect(index.byName.has('--not-a-token')).toBe(false);
    expect(index.byName.has('spacing.small')).toBe(false);
  });

  it('names the referenced token, the value matches and nothing for a color no token has', async () => {
    const [muted, dark, placeholder, border, badge, several, single, none] =
      await mapFindingsToSource(
        [
          contrast('visual/contrast-over-background', {
            color: 'rgb(119, 119, 119)',
            colorRule: { selector: '.note', property: 'color', value: 'var(--color-text-muted)' },
            suggestedColor: '#767676',
          }),
          contrast('visual/contrast-over-background', {
            color: 'rgb(160, 160, 160)',
            colorRule: { selector: '.note', property: 'color', value: 'var(--color-text-muted)' },
          }),
          contrast('visual/placeholder-contrast', { color: 'rgb(140, 140, 140)' }),
          contrast('visual/non-text-contrast', {
            colorRule: {
              selector: 'input',
              property: 'border-color',
              value: 'var(--color-border-field)',
            },
          }),
          contrast('visual/contrast-over-background', { color: 'rgb(110, 110, 110)' }),
          axe('#777777'),
          axe('#999999'),
          axe('#4a4a4a'),
        ],
        root,
        { css: false, files: [] },
      );
    expect(muted?.evidence.data?.['designTokens']).toMatchObject({
      color: '#777777',
      part: 'text',
      match: 'reference',
      total: 1,
    });
    expect(tokensOf(muted)).toEqual(['--color-text-muted src/styles/tokens.css:10']);
    expect(muted?.fix).toBe(
      'Change the color. The text color #777777 comes from the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676. Change the token, not this one element, if it is meant for this use: every element that uses it gets the fix.',
    );
    // The dark theme's definition of the same token.
    expect(tokensOf(dark)).toEqual(['--color-text-muted src/styles/tokens.css:18']);
    expect(tokensOf(placeholder)).toEqual(['--color-placeholder src/styles/tokens.css:13']);
    expect(border?.evidence.data?.['designTokens']).toMatchObject({
      part: 'border',
      match: 'reference',
    });
    expect(tokensOf(border)).toEqual(['--color-border-field src/styles/tokens.css:14']);
    expect(tokensOf(badge)).toEqual(['--badge-fg src/components/Badge.vue:7']);
    // Seven tokens have #777777: aliases first, five listed.
    expect(several?.evidence.data?.['designTokens']).toMatchObject({ match: 'value', total: 7 });
    expect(tokensOf(several)).toEqual([
      '$border-soft src/styles/_legacy.scss:4',
      '--color-caption src/styles/tokens.css:11',
      'color.text.subtle tokens/color.tokens.json:9',
      '$text-faint src/styles/_legacy.scss:2',
      '--gray-500 src/styles/tokens.css:5',
    ]);
    expect(several?.fix).toContain(
      'The text color #777777 is the value of 7 design tokens (the first 5 are listed): `$border-soft` in src/styles/_legacy.scss:4 (an alias of `$text-faint`), ',
    );
    expect(tokensOf(single)).toEqual([
      '--gray-400 src/styles/tokens.css:6',
      '--color-border-field src/styles/tokens.css:14',
    ]);
    expect(none?.evidence.data?.['designTokens']).toBeUndefined();
    expect(none?.fix).toBe('Change the color.');
    // Ids and tiers don't change.
    expect(muted?.tier).toBe('violation');
  });
});
