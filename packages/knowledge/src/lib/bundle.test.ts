import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  fixBundle,
  locationKey,
  readRepoSource,
  renderFixBundle,
  sourceSnippet,
} from '../index.js';

const repoFinding = (ruleId: string, line = 3, over: Partial<Finding> = {}): Finding =>
  createFinding({
    ruleId,
    wcag: ['2.1.1'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'repo-eslint',
    page: { url: 'repo:src/Tile.tsx', state: 'source', viewport: 'source' },
    target: { selector: 'src/Tile.tsx:4:5' },
    source: { file: 'src/Tile.tsx', line, column: 5, component: 'Tile' },
    message: `${ruleId} fired.`,
    ...over,
  });

const TILE = [
  '// Seeded barrier',
  'export function Tile({ onOpen }) {',
  '  return (',
  '    <div className="tile" onClick={onOpen}>',
  '      Open',
  '    </div>',
  '  );',
  '}',
].join('\n');

describe('sourceSnippet', () => {
  it('numbers the lines around the finding and marks its line', () => {
    const s = sourceSnippet(TILE, 'src/Tile.tsx', 4, 2);
    expect(s).toMatchObject({ firstLine: 2, lastLine: 6, focusLine: 4 });
    expect(s.text.split('\n')[2]).toBe('    <div className="tile" onClick={onOpen}>');
    expect(s.numbered.split('\n')[2]).toBe('> 4 |     <div className="tile" onClick={onOpen}>');
    expect(s.numbered.split('\n')[0]).toBe('  2 | export function Tile({ onOpen }) {');
  });

  it('clamps to the file and cuts very long lines', () => {
    const s = sourceSnippet(`a\n${'x'.repeat(500)}`, 'f.js', 99, 5);
    expect(s).toMatchObject({ firstLine: 1, lastLine: 2, focusLine: 2 });
    expect(s.text.split('\n')[1]).toHaveLength(401);
  });
});

describe('fixBundle', () => {
  const click = repoFinding('repo/jsx-a11y/click-events-have-key-events', 4);
  const stat = repoFinding('repo/jsx-a11y/no-static-element-interactions', 4);
  const other = repoFinding('repo/jsx-a11y/alt-text', 9);

  it('collects every finding at the location with guidance, correct pattern and source', () => {
    const b = fixBundle(click, {
      findings: [click, stat, other],
      sourceText: TILE,
      contextLines: 3,
      reportPath: '.clear-a11y/report.json',
    });
    expect(b.findings.map((f) => f.ruleId)).toEqual([
      'repo/jsx-a11y/click-events-have-key-events',
      'repo/jsx-a11y/no-static-element-interactions',
    ]);
    expect(b.rules.map((r) => r.ruleId)).toEqual(b.findings.map((f) => f.ruleId));
    expect(b.location).toEqual({ file: 'src/Tile.tsx', line: 4, column: 5, component: 'Tile' });
    // The sample repos' correct files ship with the index; files with code come first.
    expect(b.correctPattern[0]).toMatchObject({
      path: expect.stringMatching(/^fixtures\/repos\/.+Ok\.tsx$/),
      code: expect.stringContaining('<button'),
    });
    expect(b.source?.focusLine).toBe(4);
    expect(b.verify).toEqual({
      cli: 'clear-a11y retest .clear-a11y/report.json --repo .',
      mcp: { tool: 'retest', args: { report: '.clear-a11y/report.json' } },
    });
    expect(b.steps.join(' ')).toMatch(/all 2 findings/);
    expect(b.steps.join(' ')).toMatch(/Never add scripts, imports, dependencies/);
  });

  it('says why the source is missing, uses the scan id for MCP and never embeds local paths', () => {
    const b = fixBundle(other, {
      sourceError: 'the source file was not found in the repo',
      scanId: 's1',
    });
    expect(b.source).toBeUndefined();
    expect(b.sourceError).toMatch(/not found/);
    expect(b.verify.mcp.args).toEqual({ scanId: 's1' });
    expect(JSON.stringify(b)).not.toContain(process.cwd());
  });

  it('refuses findings without a source location', () => {
    const { source: _source, ...noSource } = other;
    expect(() => fixBundle(noSource as Finding)).toThrow(/no source location/);
    expect(locationKey(noSource as Finding)).toBeUndefined();
  });

  it('renders Markdown with untrusted parts passed through the quote function', () => {
    const b = fixBundle(click, { findings: [click, stat], sourceText: TILE });
    const quoted: string[] = [];
    const md = renderFixBundle(b, {
      quote: (t) => {
        quoted.push(t);
        return `<<${t}>>`;
      },
    });
    expect(md).toMatch(/^# Fix context: src\/Tile.tsx:4:5 \(component Tile\)/);
    expect(md).toContain('## Correct pattern (produces no findings)');
    expect(quoted.some((q) => q.includes('onClick={onOpen}'))).toBe(true);
    expect(quoted.some((q) => q.includes('click-events-have-key-events fired.'))).toBe(true);
  });
});

describe('readRepoSource', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-src-'));
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src', 'Tile.tsx'), TILE);
    await writeFile(join(root, 'src', 'big.js'), 'x'.repeat(1_000_001));
    await writeFile(join(root, 'src', 'bin.js'), 'a\0b');
    await writeFile(join(root, '.env'), 'SECRET=1');
    const outside = await mkdtemp(join(tmpdir(), 'clear-a11y-out-'));
    await writeFile(join(outside, 'x.tsx'), 'secret');
    await symlink(join(outside, 'x.tsx'), join(root, 'src', 'link.tsx'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads a source file inside the repo', async () => {
    expect(await readRepoSource(root, 'src/Tile.tsx')).toEqual({ text: TILE });
  });

  it.each([
    ['/etc/passwd.js', /not relative/],
    ['../x.tsx', /not relative/],
    ['.env', /not read for fixes/],
    ['src/link.tsx', /leaves the repo/],
    ['src/big.js', /larger than 1 MB/],
    ['src/bin.js', /not text/],
    ['src/missing.tsx', /not found/],
  ])('refuses %s', async (file, reason) => {
    const out = await readRepoSource(root, file);
    expect('error' in out && out.error).toMatch(reason);
  });
});
