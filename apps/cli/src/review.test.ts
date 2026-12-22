import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { createManualFinding } from '@clear-a11y/review';
import { run } from './program.js';
import { classifyReviewTarget } from './review.js';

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

  it('carries verdicts from an earlier session of the same pages, and re-opens them', async () => {
    const { dir, report, answers, findings } = await setup();
    const first = capture();
    await run(
      ['review', report, '--no-browser', '--import-answers', answers, '--out', dir],
      first.io,
    );
    const [firstId] = await readdir(join(dir, 'review'));

    // A new session of the same report: the answered question is not asked again.
    const second = capture();
    expect(await run(['review', report, '--no-browser', '--out', dir], second.io)).toBe(0);
    const text = second.out.join('');
    expect(text).toContain(`Carried 1 verdict(s) from earlier review session(s) ${firstId}`);
    expect(text).toContain('1 of the decisions were carried from an earlier review.');
    const secondId = (await readdir(join(dir, 'review'))).find((d) => d !== firstId) as string;
    const folder = join(dir, 'review', secondId);
    const session = JSON.parse(await readFile(join(folder, 'session.json'), 'utf-8'));
    expect(session.verdicts[findings[0]?.id as string]).toMatchObject({
      verdict: 'confirmed',
      carried: { session: firstId },
    });
    // Carried verdicts are not counted again in calibration data.
    const calibration = JSON.parse(await readFile(join(folder, 'calibration.json'), 'utf-8'));
    expect(calibration.answers).toEqual([]);

    // --no-carry asks everything again.
    const fresh = capture();
    await run(['review', report, '--no-browser', '--no-carry', '--out', dir], fresh.io);
    expect(fresh.out.join('')).not.toContain('Carried');

    // Re-open the carried verdict of the second session.
    const reopen = capture();
    expect(await run(['review', folder, '--no-browser', '--reopen-carried'], reopen.io)).toBe(0);
    expect(reopen.out.join('')).toContain('Re-opened 1 carried verdict(s)');
    const after = JSON.parse(await readFile(join(folder, 'session.json'), 'utf-8'));
    expect(after.verdicts[findings[0]?.id as string]).toBeUndefined();
    expect(after.carry.earlier[findings[0]?.id as string]).toMatchObject({
      verdict: 'confirmed',
      reopened: true,
    });
  });

  it('exports the issues logged in a session as fixture drafts, and only from a session', async () => {
    const { dir, report } = await setup();
    const c = capture();
    expect(
      await run(['review', report, '--no-browser', '--tester', 'Sam', '--out', dir], c.io),
    ).toBe(0);
    const [id] = await readdir(join(dir, 'review'));
    const folder = join(dir, 'review', id as string);
    const file = join(folder, 'session.json');
    const session = JSON.parse(await readFile(file, 'utf-8'));
    session.manual.push(
      createManualFinding({
        page: { url: 'http://127.0.0.1/form.html', state: 'default', viewport: 'desktop' },
        selector: '#c',
        sc: '1.4.3',
        note: 'Grey text on white is hard to read.',
        tester: 'Sam',
        snapshot: {
          version: 1,
          root: {
            tag: 'p',
            attrs: [],
            target: true,
            style: { color: 'rgb(170, 170, 170)' },
            children: [{ text: 'Secret Corp' }],
          },
        },
      }),
    );
    await writeFile(file, JSON.stringify(session));

    const out = join(dir, 'missed');
    const e = capture();
    expect(await run(['review', folder, '--export-missed', out], e.io)).toBe(0);
    expect(e.out.join('')).toContain('Wrote 1 fixture draft(s)');
    expect(e.out.join('')).toContain('Check every file before you share it');
    const [page] = await readdir(join(out, 'fixtures', 'site', 'wcag'));
    expect(page).toMatch(/^1-4-3-missed-[a-z0-9]{8}\.html$/);
    const html = await readFile(join(out, 'fixtures', 'site', 'wcag', page as string), 'utf-8');
    expect(html).toContain('<p id="missed-issue" style="color: rgb(170, 170, 170)">');
    expect(html).not.toContain('Secret');
    expect(await readdir(join(out, 'issues'))).toHaveLength(1);

    const r = capture();
    expect(await run(['review', report, '--export-missed', out], r.io)).toBe(2);
    expect(r.out.join('')).toContain('--export-missed needs a review session folder');
  });

  it('starts a session that walks a WCAG-EM sample, and states its coverage (#183)', async () => {
    const { dir, report } = await setup();
    const sample = join(dir, 'sample.json');
    await writeFile(
      sample,
      JSON.stringify({
        v: 1,
        site: 'http://127.0.0.1/',
        seed: 's1',
        perTemplate: 1,
        randomShare: 0.1,
        pages: 2,
        templates: [
          {
            id: 't1',
            patterns: ['/:page'],
            members: [{ url: 'http://127.0.0.1/form.html' }, { url: 'http://127.0.0.1/help.html' }],
          },
        ],
        sample: [
          { url: 'http://127.0.0.1/help.html', template: 't1', reasons: ['common'], kind: 'help' },
          { url: 'http://127.0.0.1/form.html', template: 't1', reasons: ['template'] },
        ],
        coveredBy: {},
      }),
    );
    const c = capture();
    expect(
      await run(['review', report, '--no-browser', '--sample', sample, '--out', dir], c.io),
    ).toBe(0);
    const text = c.out.join('');
    expect(text).toContain('The review walks the sample of 2 page(s) in 1 template(s), seed s1');
    expect(text).toContain('Note: 1 sampled page(s) are not in this scan');
    expect(text).toContain(
      'Sample: 0 of 2 page(s) reviewed, covering 0 of 1 template(s) (0 of 2 page(s) found).',
    );
    expect(text).toContain('Resume with: clear-a11y review');
    const [id] = await readdir(join(dir, 'review'));
    const folder = join(dir, 'review', id as string);
    const session = JSON.parse(await readFile(join(folder, 'session.json'), 'utf-8'));
    expect(session.scope.pages).toEqual([
      'http://127.0.0.1/help.html',
      'http://127.0.0.1/form.html',
    ]);
    expect(session.sample).toMatchObject({ file: sample, seed: 's1' });
    const audit = JSON.parse(await readFile(join(folder, 'audit.json'), 'utf-8'));
    expect(audit.sample.coverage).toMatchObject({ sampled: 2, reviewed: 0, open: 2 });
    expect(await readFile(join(folder, 'audit.html'), 'utf-8')).toContain('Page sample (WCAG-EM)');

    // A sample and a page list don't mix; a file that isn't a sample fails clearly.
    const both = capture();
    expect(
      await run(
        [
          'review',
          report,
          '--no-browser',
          '--sample',
          sample,
          '--page',
          'http://127.0.0.1/form.html',
        ],
        both.io,
      ),
    ).toBe(2);
    expect(both.out.join('')).toContain('either a sample or a list of pages');
    const wrong = capture();
    expect(await run(['review', report, '--no-browser', '--sample', report], wrong.io)).toBe(2);
    expect(wrong.out.join('')).toContain('is not a sample.json from clear-a11y sample');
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
});
