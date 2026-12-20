import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createFinding, type Finding, type PassRecord } from '@clear-a11y/core';
import {
  BYPASS_DIAGNOSTIC_RULES,
  bypassCases,
  bypassDiagnosticToMarkdown,
  classifyBypass,
  summarizeBypassDiagnostic,
  type BypassCaseResult,
} from './bypass-diagnostic.js';

const actDir = join(import.meta.dirname, '../../../../fixtures/external/act-rules');

const finding = (ruleId: string, tier: Finding['tier'], wcag = ['2.4.1']): Finding =>
  createFinding({
    ruleId,
    wcag,
    tier,
    confidence: 0.5,
    engine: 'engine-keyboard',
    page: { url: 'http://127.0.0.1/x.html' },
    target: { selector: 'html' },
    message: 'Test.',
    ...(tier === 'needs-review' ? { question: 'Can people skip it?' } : {}),
  });

const pass = (mechanism: string, wcag = ['2.4.1']): PassRecord => ({
  ruleId: 'keyboard/skip-link-missing',
  wcag,
  engine: 'engine-keyboard',
  page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
  selector: 'html',
  evidence: { data: { mechanism } },
});

describe('bypassCases', () => {
  it('takes the passed and failed HTML examples of the four atomic rules', () => {
    const cases = bypassCases([
      {
        ruleId: '3e12e1',
        testcaseTitle: 'Passed Example 1',
        expected: 'passed',
        relativePath: 'testcases/3e12e1/a.html',
      },
      {
        ruleId: '3e12e1',
        testcaseTitle: 'Inapplicable Example 1',
        expected: 'inapplicable',
        relativePath: 'testcases/3e12e1/b.html',
      },
      {
        ruleId: 'b40fd1',
        testcaseTitle: 'Failed Example 1',
        expected: 'failed',
        relativePath: 'testcases/b40fd1/c.html',
      },
      {
        ruleId: 'b40fd1',
        testcaseTitle: 'Failed Example 9',
        expected: 'failed',
        relativePath: 'testcases/b40fd1/d.svg',
      },
      {
        ruleId: 'cf77f2',
        testcaseTitle: 'Failed Example 1',
        expected: 'failed',
        relativePath: 'testcases/cf77f2/e.html',
      },
    ]);
    expect(cases).toEqual([
      {
        ruleId: '3e12e1',
        title: 'Passed Example 1',
        expected: 'passed',
        page: 'WAI/content-assets/wcag-act-rules/testcases/3e12e1/a.html',
      },
      {
        ruleId: 'b40fd1',
        title: 'Failed Example 1',
        expected: 'failed',
        page: 'WAI/content-assets/wcag-act-rules/testcases/b40fd1/c.html',
      },
    ]);
  });

  it('finds every diagnostic example vendored in fixtures/external/act-rules', () => {
    const { testcases } = JSON.parse(readFileSync(join(actDir, 'testcases.json'), 'utf-8'));
    const cases = bypassCases(testcases);
    expect(cases).toHaveLength(38);
    for (const r of BYPASS_DIAGNOSTIC_RULES)
      expect(cases.filter((c) => c.ruleId === r.id).length, r.id).toBeGreaterThan(0);
    for (const c of cases) expect(existsSync(join(actDir, 'site', c.page)), c.page).toBe(true);
  });
});

describe('classifyBypass', () => {
  it('calls a likely or violation 2.4.1 finding flagged', () => {
    expect(classifyBypass({ findings: [finding('keyboard/skip-link-missing', 'likely')] })).toEqual(
      {
        outcome: 'flagged',
        ruleIds: ['keyboard/skip-link-missing'],
        mechanisms: [],
      },
    );
  });

  it('calls a 2.4.1 question asked, even with a pass recorded', () => {
    const r = classifyBypass({
      findings: [finding('static/bypass', 'needs-review')],
      passes: [pass('skip-link')],
    });
    expect(r).toEqual({ outcome: 'asked', ruleIds: ['static/bypass'], mechanisms: ['skip-link'] });
  });

  it('calls a recorded pass verified, including the pass that settled a question', () => {
    expect(classifyBypass({ findings: [], passes: [pass('toggle')] }).outcome).toBe('verified');
    const settled = classifyBypass({
      findings: [],
      resolved: [
        { finding: finding('static/bypass', 'needs-review'), resolvedBy: pass('content-first') },
      ],
    });
    expect(settled).toEqual({ outcome: 'verified', ruleIds: [], mechanisms: ['content-first'] });
  });

  it('ignores findings and passes for other criteria', () => {
    expect(
      classifyBypass({
        findings: [finding('static/image-alt', 'violation', ['1.1.1'])],
        passes: [pass('contrast', ['1.4.3'])],
      }).outcome,
    ).toBe('silent');
  });
});

describe('summarizeBypassDiagnostic and its Markdown', () => {
  const result = (
    ruleId: string,
    expected: 'passed' | 'failed',
    outcome: BypassCaseResult['outcome'],
  ): BypassCaseResult => ({
    ruleId,
    title: `${expected} example`,
    expected,
    page: `p/${ruleId}.html`,
    outcome,
    ruleIds: outcome === 'asked' ? ['static/bypass'] : [],
    mechanisms: outcome === 'verified' ? ['toggle'] : [],
  });

  it('counts outcomes per mechanism and example kind', () => {
    const summary = summarizeBypassDiagnostic(
      [
        result('3e12e1', 'passed', 'verified'),
        result('3e12e1', 'passed', 'asked'),
        result('3e12e1', 'failed', 'asked'),
        result('ye5d6e', 'failed', 'silent'),
      ],
      { now: new Date('2026-12-20T00:00:00Z'), label: 'test' },
    );
    expect(summary.rows.map((r) => r.ruleId)).toEqual(['3e12e1', 'ye5d6e', '047fe0', 'b40fd1']);
    expect(summary.rows[0]).toMatchObject({
      passed: { verified: 1, asked: 1, silent: 0, flagged: 0 },
      failed: { asked: 1, flagged: 0, verified: 0, silent: 0 },
    });
    expect(summary.rows[1]?.failed.silent).toBe(1);
    const md = bypassDiagnosticToMarkdown(summary);
    expect(md).toContain('Unscored');
    expect(md).toContain('| 1/2 | 0 | 1 | 0 | 0/1 | 1 | 0 |');
    expect(md).toContain('| 0/0 | 0 | 0 | 0 | 0/1 | 0 | 1 |');
    expect(md).toContain('| 3e12e1 | passed example | passed | asked | `static/bypass` | – |');
  });
});
