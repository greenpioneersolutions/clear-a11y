import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKnowledgeIndex, writeIndexAtomically } from './generate.js';

describe('atomic index generation', () => {
  it('leaves the previous validated asset unchanged when staged bytes are invalid', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-index-'));
    const output = join(dir, 'index.json');
    await writeFile(output, '{"previous":true}\n');
    await expect(writeIndexAtomically(output, '{"schemaVersion":2}\n')).rejects.toThrow();
    expect(await readFile(output, 'utf8')).toBe('{"previous":true}\n');
  });

  it('reports sorted repository drift together and preserves a previously generated valid asset', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-drift-'));
    const root = new URL('../../../', import.meta.url);
    const project = join(dir, 'packages/knowledge');
    const output = join(project, 'index.json');
    const docs = join(dir, 'docs/rules');
    const rule = 'keyboard/focus-order-backward';
    const file = join(docs, `${rule}.md`);
    try {
      await mkdir(project, { recursive: true });
      await cp(new URL('docs', root), join(dir, 'docs'), { recursive: true });
      const states = 'packages/engines/states/README.md';
      await mkdir(join(dir, 'packages/engines/states'), { recursive: true });
      await cp(new URL(states, root), join(dir, states));
      await cp(new URL('bench-results', root), join(dir, 'bench-results'), { recursive: true });
      await cp(new URL('fixtures', root), join(dir, 'fixtures'), { recursive: true });
      const valid = await generateKnowledgeIndex(project);
      const source = await readFile(file, 'utf8');
      await writeFile(join(docs, 'duplicate-z.md'), source);
      await writeFile(join(docs, 'duplicate-a.md'), source);
      await rm(join(docs, 'keyboard/keyboard-trap.md'));
      await writeFile(join(dir, 'outside.html'), 'outside fixtures');
      await symlink(join(dir, 'outside.html'), join(dir, 'fixtures/outside.html'));
      await writeFile(
        file,
        source
          .replace(/^title:.*$/m, 'title: Drifted title')
          .replace(/^engine:.*$/m, 'engine: engine-drifted')
          .replace(/^tier:.*$/m, 'tier: violation')
          .replace(/^wcag:.*$/m, 'wcag: [9.9.9]')
          .replace(/^- Barrier:.*$/m, '- Barrier: [missing](../../../fixtures/absent.html)')
          .replace(
            /^- Correct pattern:.*$/m,
            '- Correct pattern: [outside](../../../fixtures/outside.html)',
          ),
      );
      const messages = [
        `docs/rules/${rule}.md: engine differs from RuleMeta`,
        `docs/rules/${rule}.md: missing or outside barrier fixture fixtures/absent.html`,
        `docs/rules/${rule}.md: missing or outside correct-pattern fixture fixtures/outside.html`,
        `docs/rules/${rule}.md: tier differs from RuleMeta`,
        `docs/rules/${rule}.md: title differs from RuleMeta`,
        `docs/rules/${rule}.md: unknown document WCAG 9.9.9`,
        `docs/rules/${rule}.md: wcag differs from RuleMeta`,
        'docs/rules/keyboard/keyboard-trap.md: missing rule document',
        `duplicate rule document for ${rule}: docs/rules/duplicate-a.md, docs/rules/duplicate-z.md, docs/rules/${rule}.md`,
      ];
      const failure = await generateKnowledgeIndex(project).catch((error: Error) => error);
      expect(failure).toBeInstanceOf(Error);
      const lines = (failure as Error).message.split('\n');
      expect(lines).toEqual([...lines].sort());
      for (const message of messages) expect(lines).toContain(message);
      expect(await readFile(output, 'utf8')).toBe(valid);
      expect(await readdir(project)).toEqual(['index.json']);

      await rm(join(docs, 'duplicate-a.md'));
      await rm(join(docs, 'duplicate-z.md'));
      await writeFile(file, source.replace(/^id:.*$/m, 'id: keyboard/wrong-id'));
      await expect(generateKnowledgeIndex(project)).rejects.toThrow(
        `docs/rules/${rule}.md: id differs from RuleMeta`,
      );
      await writeFile(file, source.replace(/^- Barrier:.*\n/m, ''));
      await expect(generateKnowledgeIndex(project)).rejects.toThrow(
        'Examples requires a Barrier category',
      );
      expect(await readFile(output, 'utf8')).toBe(valid);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
