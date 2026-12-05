import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import { applyEdits } from './edits.js';
import { changeCounts, unifiedDiff } from './diff.js';
import { checkPatch, GUARD_RULES } from './guard.js';
import { selectTargets } from './select.js';

const run = promisify(execFile);

/** Applies `diff` to a file holding `before` with `git apply` and returns the result. */
async function gitApply(before: string, diff: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-diff-'));
  try {
    await writeFile(join(dir, 'f.tsx'), before);
    await writeFile(join(dir, 'x.patch'), diff);
    await run('git', ['apply', 'x.patch'], { cwd: dir });
    return await readFile(join(dir, 'f.tsx'), 'utf-8');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n') + '\n';

describe('unifiedDiff', () => {
  it('writes hunks with context that git apply accepts', async () => {
    const before = lines(30);
    const after = before
      .replace('line 5\n', 'line five\n')
      .replace('line 25\n', 'line 25\nadded\n');
    const diff = unifiedDiff('f.tsx', before, after);
    expect(diff).toMatch(
      /^diff --git a\/f.tsx b\/f.tsx\n--- a\/f.tsx\n\+\+\+ b\/f.tsx\n@@ -2,7 \+2,7 @@/,
    );
    expect(diff.match(/^@@/gm)).toHaveLength(2);
    expect(await gitApply(before, diff)).toBe(after);
    expect(changeCounts(before, after)).toEqual({ added: 2, removed: 1 });
  });

  it('handles files without a final newline and changes at either end', async () => {
    for (const [before, after] of [
      ['a\nb\nc', 'a\nb\nC'],
      ['a\nb\nc', 'a\nb\nc\n'],
      ['a\nb\nc\n', 'a\nb\nc'],
      ['a\nb', 'z\na\nb'],
      ['', 'new\n'],
    ] as const) {
      const diff = unifiedDiff('f.tsx', before, after);
      expect(await gitApply(before, diff), JSON.stringify([before, after])).toBe(after);
    }
    expect(unifiedDiff('f.tsx', 'same', 'same')).toBe('');
  });
});

describe('applyEdits', () => {
  const text = 'a\n<img src={p} />\nb\n<img src={p} />\nc\n';
  const window = { first: 1, last: 3 };

  it('applies edits whose text occurs once, inside the lines around the finding', () => {
    expect(
      applyEdits(
        'x\n<img src={p} />\n',
        [{ find: '<img src={p} />', replace: '<img src={p} alt="" />' }],
        window,
      ),
    ).toEqual({
      ok: true,
      text: 'x\n<img src={p} alt="" />\n',
    });
  });

  it.each([
    [[{ find: 'missing', replace: 'x' }], /not in the file/],
    [[{ find: '<img src={p} />', replace: 'x' }], /more than once/],
    [[{ find: 'c\n', replace: 'C\n' }], /outside the lines around the finding/],
    [[{ find: 'a', replace: 'a' }], /change nothing/],
  ])('refuses %j', (edits, reason) => {
    const out = applyEdits(text, edits, window);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.reason).toMatch(reason);
  });
});

describe('checkPatch (patch guard)', () => {
  const before = '<div>\n  <img src={p} />\n</div>\n';
  const added = (line: string) =>
    checkPatch(before, before.replace('<img src={p} />', `<img src={p} />\n  ${line}`), {
      maxChangedLines: 30,
    });

  it('passes a small accessibility fix', () => {
    const ok = checkPatch(before, before.replace('<img src={p} />', '<img src={p} alt={name} />'), {
      maxChangedLines: 30,
    });
    expect(ok).toEqual({ ok: true, reasons: [], added: 1, removed: 1 });
    expect(added('<Link to="/home">Home</Link>').ok).toBe(true);
    expect(added('<button type="button" onClick={open}>Open</button>').ok).toBe(true);
  });

  it.each([
    ['<script src="https://cdn.example.com/x.js" />', /adds a URL/],
    ['<Script src="/x.js" />', /adds a script/],
    ['<iframe title="x" />', /adds a script, iframe/],
    ['<a href="javascript:void 0">x</a>', /javascript: or HTML data URL/],
    ['<div dangerouslySetInnerHTML={{ __html: x }} />', /raw HTML/],
    ['{eval(code)}', /runs code from a string/],
    ['{fetch("/collect")}', /network request/],
    ["import tracker from 'tracker';", /adds an import/],
    ['{process.env.TOKEN}', /secrets, cookies or storage/],
    ['{/* eslint-disable-next-line jsx-a11y/alt-text */}', /silences a lint/],
    ['<span aria-hidden="true">x</span>', /hides the element/],
    ['<img role="presentation" src={p} />', /hides the element/],
  ])('drops a patch that adds %s', (line, reason) => {
    const out = added(line);
    expect(out.ok).toBe(false);
    expect(out.reasons.join('; ')).toMatch(reason);
  });

  it('drops patches that are too large or remove an element', () => {
    expect(checkPatch(before, before + lines(40), { maxChangedLines: 30 }).reasons[0]).toMatch(
      /changes 40 lines; the limit is 30/,
    );
    expect(checkPatch(before, '<div>\n</div>\n', { maxChangedLines: 30 }).reasons).toContain(
      'removes an element',
    );
  });

  it('keeps every rule linear on hostile input', () => {
    const hostile = [
      '//a.'.repeat(20_000),
      '<'.repeat(50_000),
      'role='.repeat(20_000),
      'a.'.repeat(50_000),
    ];
    const start = performance.now();
    for (const rule of GUARD_RULES) for (const h of hostile) rule.pattern.test(h);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe('selectTargets', () => {
  const at = (file: string, line: number, ruleId: string, tier: Tier = 'likely'): Finding =>
    createFinding({
      ruleId,
      wcag: ['1.1.1'],
      tier,
      confidence: 0.8,
      engine: 'repo-eslint',
      page: { url: `repo:${file}`, state: 'source', viewport: 'none' },
      target: { selector: `${file}:${line}` },
      source: { file, line },
      message: 'm',
      ...(tier === 'needs-review' ? { question: 'Is it?' } : {}),
    });
  const findings = [
    at('src/B.tsx', 4, 'repo/x/b'),
    at('src/B.tsx', 4, 'repo/x/a', 'violation'),
    at('src/A.tsx', 9, 'repo/x/c'),
    at('src/C.tsx', 1, 'repo/x/d', 'needs-review'),
    { ...at('src/D.tsx', 1, 'repo/x/e'), source: undefined } as Finding,
  ];

  it('groups by location, most severe first, and counts what it leaves out', () => {
    const s = selectTargets({ findings }, { tiers: ['violation', 'likely'], max: 10 });
    expect(s.targets.map((t) => [t.key, t.tier, t.findings.map((f) => f.ruleId)])).toEqual([
      ['src/B.tsx:4', 'violation', ['repo/x/a', 'repo/x/b']],
      ['src/A.tsx:9', 'likely', ['repo/x/c']],
    ]);
    expect(s.left).toEqual({ noSource: 1, tier: 1, notAsked: 0, overLimit: 0 });
  });

  it('limits locations per run and filters by finding id', () => {
    expect(
      selectTargets({ findings }, { tiers: ['violation', 'likely'], max: 1 }).left.overLimit,
    ).toBe(1);
    const one = selectTargets(
      { findings },
      { tiers: ['violation', 'likely'], max: 10, findingIds: [findings[2]?.id ?? ''] },
    );
    expect(one.targets.map((t) => t.key)).toEqual(['src/A.tsx:9']);
    expect(one.left.notAsked).toBe(2);
  });
});
