import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { run } from './program.js';
import { classifyReviewTarget, defaultTester } from './review.js';

const finding = (selector: string, tier: 'needs-review' | 'violation') =>
  createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier,
    confidence: 0.8,
    engine: 'engine-keyboard',
    page: { url: 'http://127.0.0.1/form.html' },
    target: { selector },
    message: `No visible focus on ${selector}.`,
    ...(tier === 'needs-review' ? { question: 'Can you see where focus is on this control?' } : {}),
  });

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-review-cli-'));
  const findings = [finding('#a', 'needs-review'), finding('#b', 'violation')];
  const result: ScanResult = {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:01:00.000Z',
    targets: ['http://127.0.0.1/form.html'],
    pages: [],
    findings,
    errors: [],
    summary: summarize(findings),
  };
  const report = join(dir, 'report.json');
  await writeFile(report, JSON.stringify(result));
  const answers = join(dir, 'answers.json');
  await writeFile(
    answers,
    JSON.stringify({
      tool: 'clear-a11y',
      report: 'x',
      exportedAt: '2026-12-02T00:00:00.000Z',
      answers: [{ findingId: findings[0]?.id, answer: 'no' }],
    }),
  );
  return { dir, report, answers, findings };
}

const capture = () => {
  const out: string[] = [];
  return {
    out,
    io: {
      out: (t: string) => out.push(t),
      err: (t: string) => out.push(t),
      setExitCode: () => undefined,
    },
  };
};

describe('clear-a11y review', () => {
  it('starts a session from a report, imports answers and writes the audit report', async () => {
    const { dir, report, answers, findings } = await setup();
    const c = capture();
    const code = await run(
      [
        'review',
        report,
        '--no-browser',
        '--import-answers',
        answers,
        '--tester',
        'Sam',
        '--out',
        dir,
      ],
      c.io,
    );
    const text = c.out.join('');
    expect(code).toBe(0);
    expect(text).toContain('Started review session');
    expect(text).toContain('Imported 1 answer(s)');
    expect(text).toContain(
      'Review: 1 confirmed, 0 rejected, 0 skipped, 1 not reviewed, 0 logged by you.',
    );
    const [id] = await readdir(join(dir, 'review'));
    const folder = join(dir, 'review', id as string);
    expect(text).toContain(`Resume with: clear-a11y review`);
    const session = JSON.parse(await readFile(join(folder, 'session.json'), 'utf-8'));
    expect(session).toMatchObject({ tester: 'Sam', source: { report } });
    expect(session.verdicts[findings[0]?.id as string]).toMatchObject({
      verdict: 'confirmed',
      source: 'import',
    });
    const audit = JSON.parse(await readFile(join(folder, 'audit.json'), 'utf-8'));
    expect(audit.summary).toMatchObject({ confirmed: 1, notReviewed: 1 });
    expect(await readFile(join(folder, 'audit.html'), 'utf-8')).toContain(
      '<h1>Accessibility audit',
    );
    const calibration = JSON.parse(await readFile(join(folder, 'calibration.json'), 'utf-8'));
    expect(calibration.answers[0]).toMatchObject({ answer: 'no', verdict: 'confirmed' });

    // Resume the same session folder.
    const again = capture();
    expect(await run(['review', folder, '--no-browser', '--tester', 'Other'], again.io)).toBe(0);
    expect(again.out.join('')).toContain('this session belongs to Sam');
    expect(again.out.join('')).toContain(`Resuming review session ${id}`);
  });

  it('classifies targets and fails clearly on bad input', async () => {
    expect(classifyReviewTarget(['https://a.test/', 'http://b.test/'])).toEqual({
      kind: 'urls',
      urls: ['https://a.test/', 'http://b.test/'],
    });
    expect(classifyReviewTarget(['report.json'])).toEqual({ kind: 'report', path: 'report.json' });
    expect(() => classifyReviewTarget(['a.json', 'b.json'])).toThrow(/one report/);
    const c = capture();
    expect(await run(['review', '/nope/report.json', '--no-browser'], c.io)).toBe(2);
    expect(c.out.join('')).toContain('clear-a11y: ');
  });

  it('names the tester from the environment or the user name', () => {
    expect(defaultTester({ CLEAR_A11Y_TESTER: ' Ada ' })).toBe('Ada');
    expect(defaultTester({}).length).toBeGreaterThan(0);
  });
});
