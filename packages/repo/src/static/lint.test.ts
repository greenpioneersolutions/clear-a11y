import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RepoDetection } from '../detect/detect-repo.js';
import { resolveRepoConfig } from '../config.js';
import type { AngularPlugin } from './eslint-config.js';
import { lintRepo } from './lint.js';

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

// A plugin with no rules and no templates to lint: only the wiring matters here.
const plugin = {
  plugin: { rules: {} },
  parser: {},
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
