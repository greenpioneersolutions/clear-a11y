import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('knowledge package tarball', () => {
  it('contains only public assets and imports without workspace sources', () => {
    const projectRoot = resolve(import.meta.dirname, '..');
    const temp = mkdtempSync(join(tmpdir(), 'clear-a11y-knowledge-pack-'));
    execFileSync('pnpm', ['pack', '--pack-destination', temp], { cwd: projectRoot, stdio: 'pipe' });
    const tarball = join(
      temp,
      readdirSync(temp).find((name) => name.includes('knowledge') && name.endsWith('.tgz'))!,
    );
    const listing = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n');
    expect(listing.some((path) => path.endsWith('/index.json'))).toBe(true);
    expect(
      listing.some(
        (path) => path.includes('/scripts/') || path.includes('/src/') || path.includes('/test/'),
      ),
    ).toBe(false);
    const consumer = join(temp, 'consumer');
    mkdirSync(join(consumer, 'node_modules/@clear-a11y'), { recursive: true });
    execFileSync('tar', ['-xzf', tarball, '-C', consumer]);
    symlinkSync(
      join(consumer, 'package'),
      join(consumer, 'node_modules/@clear-a11y/knowledge'),
      'dir',
    );
    for (const dependency of ['zod', 'tslib'])
      symlinkSync(
        realpathSync(resolve(projectRoot, `node_modules/${dependency}`)),
        join(consumer, `node_modules/${dependency}`),
        'dir',
      );
    writeFileSync(
      join(consumer, 'smoke.mjs'),
      `import { deepStrictEqual, strictEqual } from 'node:assert';
import { explainRule, getKnowledgeIndex } from '@clear-a11y/knowledge';
import asset from '@clear-a11y/knowledge/index.json' with { type: 'json' };
deepStrictEqual(getKnowledgeIndex(), asset);
strictEqual(asset.schemaVersion, 1);
strictEqual(explainRule('keyboard/focus-order-backward').rule.tier, 'likely');
`,
    );
    execFileSync(process.execPath, ['smoke.mjs'], { cwd: consumer, stdio: 'pipe' });
  });
});
