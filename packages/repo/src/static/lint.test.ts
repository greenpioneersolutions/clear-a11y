import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RepoDetection } from '../detect/detect-repo.js';
import { resolveRepoConfig } from '../config.js';
import * as svelte from 'svelte/compiler';
import type { AngularPlugin } from './eslint-config.js';
import { lintRepo } from './lint.js';
import type { SvelteCompiler } from './svelte/lint.js';

const detection = (over: Partial<RepoDetection>): RepoDetection => ({
  packageManager: 'npm',
  frameworks: [],
  storybook: { present: false } as RepoDetection['storybook'],
  typescript: false,
  javascript: true,
  packages: ['.'],
  sourceDirs: ['src'],
  sourceGlobs: [],
  linters: [],
  unsupported: [],
  ...over,
});

// A plugin with no rules and a parser that returns an empty program: only the wiring matters here.
const plugin = {
  plugin: { rules: {} },
  parser: {
    parseForESLint: (text: string) => {
      const lines = text.split('\n');
      return {
        ast: {
          type: 'Program',
          body: [],
          sourceType: 'module',
          tokens: [],
          comments: [],
          range: [0, text.length],
          loc: {
            start: { line: 1, column: 0 },
            end: { line: lines.length, column: lines[lines.length - 1]?.length ?? 0 },
          },
        },
      };
    },
  },
  from: 'test',
} as unknown as AngularPlugin;

describe('lintRepo angularSkipped', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-lint-'));
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src', 'a.html'), '<p>hi</p>');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('is true for an Angular repo whose plugins are not trusted', async () => {
    const r = await lintRepo(root, detection({ linters: ['angular'] }), resolveRepoConfig({}));
    expect(r.angularSkipped).toBe(true);
    expect(r.notices.join(' ')).toContain('Angular templates were not linted');
  });

  it('is false when the Angular plugin is injected', async () => {
    const r = await lintRepo(root, detection({ linters: ['angular'] }), resolveRepoConfig({}), {
      angular: plugin,
    });
    expect(r.angularSkipped).toBe(false);
    expect(r.files).toEqual(['src/a.html']);
    expect(r.errors).toEqual([]);
  });

  it('is true when plugins are trusted but the Angular plugin cannot be loaded', async () => {
    // The temp dir has no node_modules, so @angular-eslint cannot be resolved from it.
    const r = await lintRepo(
      root,
      detection({ linters: ['angular'] }),
      resolveRepoConfig({ trustRepoPlugins: true }),
    );
    expect(r.angularSkipped).toBe(true);
    expect(r.notices.join(' ')).toContain('Angular templates were not linted');
  });

  it('is false for an unsupported framework only', async () => {
    const r = await lintRepo(
      root,
      detection({ unsupported: ['svelte'] as RepoDetection['unsupported'] }),
      resolveRepoConfig({}),
    );
    expect(r.angularSkipped).toBe(false);
    expect(r.truncated).toBe(false);
  });
});

describe('lintRepo svelteSkipped', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-lint-'));
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src', 'Card.svelte'), '<img src="/a.png">\n');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('lints .svelte files with the Svelte compiler', async () => {
    const r = await lintRepo(root, detection({ linters: ['svelte'] }), resolveRepoConfig({}), {
      svelte: svelte as unknown as SvelteCompiler,
    });
    expect(r.svelteSkipped).toBe(false);
    expect(r.notices).toEqual([]);
    expect(r.files).toEqual(['src/Card.svelte']);
    expect(r.messages.map((m) => [m.file, m.lintRuleId, m.line])).toEqual([
      ['src/Card.svelte', 'svelte/a11y_missing_attribute', 1],
    ]);
  });

  it('finds the compiler from its own resolution when none is given', async () => {
    const r = await lintRepo(root, detection({ linters: ['svelte'] }), resolveRepoConfig({}));
    expect(r.svelteSkipped).toBe(false);
    expect(r.messages).toHaveLength(1);
  });

  it('skips .svelte files with a notice, not an error, when svelte is not installed', async () => {
    const r = await lintRepo(root, detection({ linters: ['svelte'] }), resolveRepoConfig({}), {
      svelte: null,
    });
    expect(r.svelteSkipped).toBe(true);
    expect(r.truncated).toBe(false);
    expect(r.errors).toEqual([]);
    expect(r.files).toEqual([]);
    expect(r.notices).toEqual([
      expect.stringContaining(
        'Svelte components were not linted: the Svelte compiler is not installed',
      ),
    ]);
  });
});
