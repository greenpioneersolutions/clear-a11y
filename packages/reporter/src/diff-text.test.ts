import {
  createFinding,
  diffScans,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { diffToText } from './diff-text.js';

const URL = 'http://localhost:3000/checkout';
const f = (selector: string, tier: Finding['tier'] = 'violation'): Finding =>
  createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier,
    confidence: 0.9,
    engine: 'engine-keyboard',
    page: { url: URL },
    target: { selector },
    message: `No visible focus on ${selector}.`,
    ...(tier === 'needs-review' ? { question: 'Is focus visible?' } : {}),
  });
const run = (findings: Finding[], pages = [URL]): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0' },
  startedAt: '2026-12-01T10:00:00.000Z',
  finishedAt: '2026-12-01T10:00:05.000Z',
  targets: ['http://localhost:3000/'],
  pages: pages.map((url) => ({ url, viewport: 'desktop', states: ['default'] })),
  findings,
  errors: [],
  summary: summarize(findings),
});

describe('diffToText', () => {
  it('leads with the counts and lists new and fixed findings with short paths', () => {
    const text = diffToText(diffScans(run([f('#a'), f('#b', 'likely')]), run([f('#a'), f('#c')])));
    expect(text.split('\n')[0]).toBe('1 new, 1 fixed, 1 recurring (1 new violation)');
    expect(text).toContain('New (1)\n  + violation    keyboard/focus-not-visible  #c');
    expect(text).toContain('Fixed (1)\n  - likely');
    expect(text).toContain('WCAG 2.4.7 · /checkout');
    expect(text).not.toContain('Recurring (');
    expect(text).not.toContain('\u001b[');
  });

  it('says so when nothing changed, and counts findings it could not re-check', () => {
    const text = diffToText(diffScans(run([f('#a')]), run([], [])));
    expect(text).toMatch(/^0 new, 0 fixed, 0 recurring\n/);
    expect(text).toContain('1 earlier finding(s) not re-checked');
    expect(text).toContain('No change since the last run.');
  });

  it('describes a first run and caps long lists', () => {
    const many = Array.from({ length: 4 }, (_, i) => f(`#x${i}`));
    const text = diffToText(diffScans(undefined, run(many)), { maxPerList: 2 });
    expect(text.split('\n')[0]).toBe('First run: 4 finding(s) (4 new violations)');
    expect(text).toContain('Findings (4)');
    expect(text).toContain('… and 2 more');
  });

  it('cuts long messages so each finding stays on a few lines', () => {
    const long = {
      ...f('#long'),
      message: `Buttons must have discernible text: ${'x '.repeat(200)}`,
    };
    const text = diffToText(diffScans(undefined, run([long])), { messageChars: 60 });
    const line = text.split('\n').find((l) => l.includes('Buttons must'));
    expect(line?.trim().length).toBe(60);
    expect(line?.trim().endsWith('…')).toBe(true);
  });

  it('colours new red and fixed green when asked, and can list recurring findings', () => {
    const text = diffToText(diffScans(run([f('#a'), f('#b')]), run([f('#a'), f('#c')])), {
      color: true,
      showRecurring: true,
    });
    expect(text).toContain('\u001b[31m1 new\u001b[0m');
    expect(text).toContain('\u001b[32m1 fixed\u001b[0m');
    expect(text).toContain('Recurring (1)');
  });
});
