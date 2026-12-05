import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixturesExpectedDir, openFixture } from '@clear-a11y/test-utils';
import { createVoiceEngine } from '../src/index.js';

async function scanFixture(page: string) {
  const fixture = await openFixture(page);
  try {
    return await createVoiceEngine().run(fixture.ctx);
  } finally {
    await fixture.close();
  }
}

const summary = (findings: Awaited<ReturnType<typeof scanFixture>>) =>
  findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`);

describe('engine-voice (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await scanFixture('blank.html')).toEqual([]);
  });

  it.each([
    ['voice/no-match.html', 'voice/no-match #offers likely'],
    ['voice/ambiguous-name.html', 'voice/ambiguous-name #edit-1 needs-review'],
    ['voice/non-actionable-match.html', 'voice/non-actionable-match #subscribe likely'],
    ['voice/no-visible-label.html', 'voice/no-visible-label #size-guide needs-review'],
    ['voice/hidden-from-numbers.html', 'voice/hidden-from-numbers #favourite likely'],
  ])('finds the seeded barrier on %s', async (page, expected) => {
    expect(summary(await scanFixture(page))).toEqual([expected]);
  });

  it.each([
    'voice/no-match-ok.html',
    'voice/ambiguous-name-ok.html',
    'voice/non-actionable-match-ok.html',
    'voice/no-visible-label-ok.html',
    'voice/hidden-from-numbers-ok.html',
    'voice/ok.html',
    'at/label-in-name-ok.html',
    'at/link-text-generic-ok.html',
    'static/ok.html',
  ])('stays silent on the correct pattern %s', async (page) => {
    expect(summary(await scanFixture(page))).toEqual([]);
  });

  it('gives the evidence a person needs: the command, the label and what it reached', async () => {
    const [f] = await scanFixture('voice/no-match.html');
    expect(f?.message).toContain('"click Email me offers"');
    expect(f?.evidence.data).toMatchObject({
      command: 'click Email me offers',
      visibleLabel: 'Email me offers',
      labelSource: 'adjacent',
      accessibleName: 'Marketing consent',
      reaches: [],
    });
    const [g] = await scanFixture('voice/ambiguous-name.html');
    expect(g?.evidence.data).toMatchObject({
      count: 3,
      controls: ['#edit-1', '#edit-2', '#edit-3'],
    });
    expect(g?.question).toBeTruthy();
  });

  it('reports nothing (any tier) on every correct-pattern page of the fixture site', async () => {
    const ok: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith('.json')) {
          const json = JSON.parse(readFileSync(full, 'utf-8')) as {
            page: string;
            correctPattern: boolean;
          };
          if (json.correctPattern) ok.push(json.page);
        }
      }
    };
    walk(fixturesExpectedDir());
    expect(ok.length).toBeGreaterThan(20);
    const noisy: string[] = [];
    for (const page of ok.sort()) {
      for (const f of await scanFixture(page))
        noisy.push(`${page}: ${f.ruleId} ${f.target.selector}`);
    }
    expect(noisy).toEqual([]);
  }, 300_000);
});
