import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('deterministic knowledge generation', () => {
  it('produces identical bytes when dependencies and the validated asset already exist', () => {
    const root = resolve(import.meta.dirname, '..');
    const workspace = resolve(root, '../..');
    const index = resolve(root, 'index.json');
    const hash = () => createHash('sha256').update(readFileSync(index)).digest('hex');
    const before = hash();
    execFileSync('node', ['.generator/scripts/generate.js'], { cwd: root, stdio: 'pipe' });
    expect(hash()).toBe(before);
    const bytes = readFileSync(index, 'utf8');
    const generated = JSON.parse(bytes) as {
      wcag: { fixtureCoverage: { generatedAt: string } }[];
    };
    const benchmark = JSON.parse(
      readFileSync(resolve(workspace, 'bench-results/latest.json'), 'utf8'),
    ) as { generatedAt: string };
    expect(bytes).not.toContain(`${workspace}/`);
    expect(
      generated.wcag.every(
        (criterion) => criterion.fixtureCoverage.generatedAt === benchmark.generatedAt,
      ),
    ).toBe(true);
  });
});
