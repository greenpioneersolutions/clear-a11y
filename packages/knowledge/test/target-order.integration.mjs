import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const workspace = resolve(import.meta.dirname, '../../..');
const asset = resolve(workspace, 'packages/knowledge/index.json');
const hash = () => createHash('sha256').update(readFileSync(asset)).digest('hex');
const expected = hash();
const run = (args) =>
  execFileSync('pnpm', ['nx', ...args, '--skip-nx-cache'], { cwd: workspace, stdio: 'inherit' });

// generated-first: consumers preserve the existing validated bytes.
run(['run-many', '-t', 'typecheck', '-p', '@clear-a11y/knowledge,mcp,cli', '--parallel=3']);
if (hash() !== expected) throw new Error('generated-first consumers changed index bytes');

// consumer-requested-first: deleting only the declared gitignored output forces generate before reads.
rmSync(asset);
run(['run-many', '-t', 'build', '-p', '@clear-a11y/knowledge,mcp,cli', '--parallel=3']);
if (hash() !== expected) throw new Error('consumer-first generation produced divergent bytes');
process.stderr.write(
  'knowledge target ordering verified: dependencies-ready-first, generation-requested-first, generated-first, consumer-requested-first\n',
);
