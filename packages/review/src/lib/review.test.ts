import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAuditReport, type AuditReport } from './audit.js';
import { auditTitle, renderAuditHtml } from './audit-html.js';
import {
  answerToVerdict,
  CalibrationExportSchema,
  sessionCalibration,
  verdictToAnswer,
} from './calibration.js';
import { importReportAnswers } from './import.js';
import { toOverlayItem } from './live.js';
import { createManualFinding, HUMAN_ENGINE } from './manual.js';
import { buildQueue, nextPending, orderFindings, startIndex } from './queue.js';
import {
  addManualFinding,
  applyVerdict,
  createSession,
  formatDuration,
  newSessionId,
  recordRun,
  sessionStats,
  setCursor,
} from './session.js';
import { viewportFor } from './states.js';
import {
  defaultTester,
  isSessionPath,
  loadSession,
  saveSession,
  writeSessionOutputs,
} from './store.js';
import { finding, scanResult } from '../../test/data.js';

const A = 'http://127.0.0.1:4173/a.html';
const B = 'http://127.0.0.1:4173/b.html';
const NOW = new Date('2026-12-04T10:00:00.000Z');
const TOOL = { name: 'clear-a11y', version: '0.1.0' };

/** Id of the n-th finding (throws instead of a non-null assertion). */
const idAt = (list: readonly { id: string }[], n: number): string => {
  const f = list[n];
  if (!f) throw new Error(`no finding ${n}`);
  return f.id;
};

const sessionOf = (findings = [finding()]) =>
  createSession({
    result: scanResult(findings),
    reportPath: '.clear-a11y/report.json',
    tester: 'Sam Tester',
    now: NOW,
    id: 'test-session',
  });

describe('createSession', () => {
  it('snapshots the findings, scope and source', () => {
    const s = sessionOf([finding({ url: A }), finding({ url: B, selector: '#x' })]);
    expect(s.format).toBe('clear-a11y-review-session');
    expect(s.tester).toBe('Sam Tester');
    expect(s.scope.pages).toEqual([A, B]);
    expect(s.source).toMatchObject({ report: '.clear-a11y/report.json', tool: TOOL });
    expect(s.findings).toHaveLength(2);
    expect(s.verdicts).toEqual({});
    expect(s.createdAt).toBe(NOW.toISOString());
  });

  it('limits the scope to the pages asked for', () => {
    const s = createSession({
      result: scanResult([finding({ url: A }), finding({ url: B })]),
      reportPath: 'r.json',
      tester: 'T',
      pages: [B],
    });
    expect(s.scope.pages).toEqual([B]);
    expect(buildQueue(s).map((q) => q.finding.page.url)).toEqual([B]);
    // Out-of-scope findings stay in the session.
    expect(s.findings).toHaveLength(2);
  });

  it('rejects an empty tester name and a scope with no findings', () => {
    expect(() => createSession({ result: scanResult([]), reportPath: 'r', tester: ' ' })).toThrow(
      /tester/,
    );
    expect(() =>
      createSession({ result: scanResult([finding()]), reportPath: 'r', tester: 'T', pages: [B] }),
    ).toThrow(/none of the pages/);
  });

  it('makes sortable, filesystem-safe ids', () => {
    expect(newSessionId(NOW)).toMatch(/^20261204-100000-[0-9a-f]{8}$/);
  });
});

describe('queue order', () => {
  it('puts needs-review first, then likely, then violation within a page state', () => {
    const v = finding({ tier: 'violation', selector: '#v' });
    const l = finding({ tier: 'likely', selector: '#l' });
    const n = finding({ tier: 'needs-review', selector: '#n' });
    expect(orderFindings([v, l, n]).map((f) => f.target.selector)).toEqual(['#n', '#l', '#v']);
  });

  it('groups by page and state so each page loads once', () => {
    const list = [
      finding({ url: A, tier: 'violation', selector: '#a1' }),
      finding({ url: B, tier: 'violation', selector: '#b1' }),
      finding({ url: A, tier: 'needs-review', selector: '#a2', state: 'dialog:open#d' }),
      finding({ url: A, tier: 'likely', selector: '#a3' }),
      finding({ url: B, tier: 'likely', selector: '#b2' }),
    ];
    const order = orderFindings(list).map((f) => f.target.selector);
    // Page A has a needs-review item, so it comes first; default state before the dialog state.
    expect(order).toEqual(['#a3', '#a1', '#a2', '#b2', '#b1']);
    const keys = orderFindings(list).map((f) => `${f.page.url}|${f.page.state}`);
    const changes = keys.filter((k, i) => i === 0 || keys[i - 1] !== k);
    expect(new Set(changes).size).toBe(changes.length); // no group is visited twice
  });

  it('keeps viewports of a page together and is stable', () => {
    const list = [
      finding({ selector: '#1', viewport: 'reflow' }),
      finding({ selector: '#2', viewport: 'desktop' }),
      finding({ selector: '#3', viewport: 'reflow' }),
    ];
    expect(orderFindings(list).map((f) => f.target.selector)).toEqual(['#1', '#3', '#2']);
  });

  it('finds the next pending item, wrapping, and resumes at the cursor', () => {
    const list = [
      finding({ selector: '#1' }),
      finding({ selector: '#2' }),
      finding({ selector: '#3' }),
    ];
    let s = sessionOf(list);
    s = applyVerdict(s, { findingId: idAt(list, 0), verdict: 'confirmed' });
    const q = buildQueue(s);
    expect(nextPending(q, 0)).toBe(1);
    expect(nextPending(q, 3)).toBe(1);
    expect(startIndex(setCursor(s, idAt(list, 2)), q)).toBe(2);
    expect(startIndex(setCursor(s, idAt(list, 0)), q)).toBe(1); // cursor already decided
    s = applyVerdict(applyVerdict(s, { findingId: idAt(list, 1), verdict: 'rejected' }), {
      findingId: idAt(list, 2),
      verdict: 'skipped',
    });
    expect(nextPending(buildQueue(s))).toBe(-1);
  });
});

describe('verdicts', () => {
  it('records a verdict without touching the finding or its tier', () => {
    const f = finding({ tier: 'likely' });
    const s = sessionOf([f]);
    const next = applyVerdict(s, {
      findingId: f.id,
      verdict: 'rejected',
      note: '  decorative  ',
      timeSpentMs: 4200.4,
      now: NOW,
    });
    expect(next.verdicts[f.id]).toEqual({
      findingId: f.id,
      verdict: 'rejected',
      note: 'decorative',
      decidedAt: NOW.toISOString(),
      timeSpentMs: 4200,
      source: 'live',
    });
    expect(next.findings).toEqual(s.findings);
    expect(next.findings[0]?.tier).toBe('likely');
    expect(s.verdicts).toEqual({}); // input unchanged
  });

  it('replaces a verdict and adds the time when decided again', () => {
    const f = finding();
    let s = applyVerdict(sessionOf([f]), {
      findingId: f.id,
      verdict: 'confirmed',
      timeSpentMs: 1000,
    });
    s = applyVerdict(s, { findingId: f.id, verdict: 'rejected', timeSpentMs: 500 });
    expect(s.verdicts[f.id]).toMatchObject({ verdict: 'rejected', timeSpentMs: 1500 });
    expect(s.verdicts[f.id]?.note).toBeUndefined();
    expect(s.findings).toHaveLength(1);
  });

  it('refuses verdicts for findings that are not in the session', () => {
    expect(() => applyVerdict(sessionOf(), { findingId: 'nope', verdict: 'confirmed' })).toThrow();
  });

  it('counts verdicts, runs and the average time per item', () => {
    const list = [
      finding({ selector: '#1' }),
      finding({ selector: '#2' }),
      finding({ selector: '#3' }),
    ];
    let s = sessionOf(list);
    s = applyVerdict(s, { findingId: idAt(list, 0), verdict: 'confirmed', timeSpentMs: 3000 });
    s = applyVerdict(s, { findingId: idAt(list, 1), verdict: 'rejected', timeSpentMs: 5000 });
    s = applyVerdict(s, { findingId: idAt(list, 2), verdict: 'confirmed', source: 'import' });
    s = recordRun(s, new Date('2026-12-04T10:00:00Z'), new Date('2026-12-04T10:02:00Z'));
    s = recordRun(s, new Date('2026-12-04T11:00:00Z'), new Date('2026-12-04T11:00:30Z'));
    s = recordRun(s, new Date('2026-12-04T12:00:00Z'), new Date('2026-12-04T11:00:00Z')); // ignored
    expect(sessionStats(s)).toMatchObject({
      inScope: 3,
      confirmed: 2,
      rejected: 1,
      pending: 0,
      totalTimeMs: 150_000,
      liveDecided: 2,
      averageItemMs: 4000,
    });
    expect(s.runs).toHaveLength(2);
  });

  it('formats durations', () => {
    expect(formatDuration(12_400)).toBe('12 s');
    expect(formatDuration(450)).toBe('0.5 s');
    expect(formatDuration(4_240)).toBe('4.2 s');
    expect(formatDuration(200_000)).toBe('3 min 20 s');
    expect(formatDuration(3_900_000)).toBe('1 h 5 min');
  });
});

describe('calibration', () => {
  it('follows the question convention: yes means no barrier', () => {
    expect(verdictToAnswer('confirmed')).toBe('no');
    expect(verdictToAnswer('rejected')).toBe('yes');
    expect(verdictToAnswer('skipped')).toBe('skip');
    for (const v of ['confirmed', 'rejected', 'skipped'] as const) {
      expect(answerToVerdict(verdictToAnswer(v))).toBe(v);
    }
  });

  it('writes every verdict in the desktop calibration export format', () => {
    const f = finding({ tier: 'needs-review' });
    const s = applyVerdict(sessionOf([f, finding({ selector: '#other' })]), {
      findingId: f.id,
      verdict: 'confirmed',
      note: 'no ring at all',
      now: NOW,
    });
    const exp = CalibrationExportSchema.parse(sessionCalibration(s, '0.1.0', NOW));
    expect(exp).toMatchObject({
      format: 'clear-a11y-calibration',
      version: 1,
      appVersion: '0.1.0',
    });
    expect(exp.answers).toEqual([
      {
        findingId: f.id,
        scanId: 'test-session',
        ruleId: f.ruleId,
        engine: 'engine-keyboard',
        wcag: ['2.4.7'],
        tierAtTime: 'needs-review',
        confidence: 0.9,
        answer: 'no',
        verdict: 'confirmed',
        note: 'no ring at all',
        answeredAt: NOW.toISOString(),
        appVersion: '0.1.0',
      },
    ]);
  });
});

describe('importReportAnswers', () => {
  const nr = finding({ tier: 'needs-review', selector: '#nr' });
  const other = finding({ tier: 'needs-review', selector: '#other' });
  const file = (answers: { findingId: string; answer: 'yes' | 'no' | null }[]) => ({
    tool: 'clear-a11y',
    report: 'abc',
    exportedAt: NOW.toISOString(),
    answers: answers.map((a) => ({ ...a, ruleId: 'r/x', url: A, selector: '#nr', question: 'Q?' })),
  });

  it('maps "no" to confirmed and "yes" to rejected', () => {
    const { session, summary } = importReportAnswers(
      sessionOf([nr, other]),
      file([
        { findingId: nr.id, answer: 'no' },
        { findingId: other.id, answer: 'yes' },
      ]),
      NOW,
    );
    expect(session.verdicts[nr.id]).toMatchObject({
      verdict: 'confirmed',
      source: 'import',
      timeSpentMs: 0,
    });
    expect(session.verdicts[other.id]).toMatchObject({ verdict: 'rejected', source: 'import' });
    expect(summary).toEqual({
      imported: 2,
      unanswered: 0,
      unknown: [],
      keptLive: 0,
      replacedCarried: 0,
    });
  });

  it('skips unanswered and unknown findings and keeps live verdicts', () => {
    const live = applyVerdict(sessionOf([nr, other]), { findingId: nr.id, verdict: 'rejected' });
    const { session, summary } = importReportAnswers(
      live,
      file([
        { findingId: nr.id, answer: 'no' },
        { findingId: other.id, answer: null },
        { findingId: 'from-another-scan', answer: 'no' },
      ]),
    );
    expect(session.verdicts[nr.id]?.verdict).toBe('rejected');
    expect(session.verdicts[other.id]).toBeUndefined();
    expect(summary).toEqual({
      imported: 0,
      unanswered: 1,
      unknown: ['from-another-scan'],
      keptLive: 1,
      replacedCarried: 0,
    });
  });

  it('rejects files that are not report answers', () => {
    expect(() => importReportAnswers(sessionOf(), { answers: [] })).toThrow(/answers file/);
  });
});

describe('manual findings', () => {
  const input = {
    page: { url: A, state: 'default', viewport: 'desktop' },
    selector: '#promo',
    sc: '1.4.3',
    note: 'Grey text on the promo image is hard to read.',
    tester: 'Sam Tester',
    now: NOW,
  };

  it('become findings from engine "human"', () => {
    const f = createManualFinding({ ...input, name: 'Spring sale', html: '<p id="promo">' });
    expect(f).toMatchObject({
      ruleId: 'human/manual',
      engine: HUMAN_ENGINE,
      wcag: ['1.4.3'],
      tier: 'violation',
      confidence: 1,
      target: { selector: '#promo', name: 'Spring sale' },
      message: input.note,
      evidence: { html: '<p id="promo">', data: { tester: 'Sam Tester' } },
    });
    const later = createManualFinding({ ...input, now: new Date(NOW.getTime() + 1000) });
    expect(later.id).not.toBe(f.id);
  });

  it('need a real success criterion, a note and an element', () => {
    expect(() => createManualFinding({ ...input, sc: '9.9.9' })).toThrow(/success criterion/);
    expect(() => createManualFinding({ ...input, sc: '4.1.1' })).toThrow(/success criterion/);
    expect(() => createManualFinding({ ...input, note: ' ' })).toThrow(/note/);
    expect(() => createManualFinding({ ...input, selector: '' })).toThrow(/element/);
  });
});

describe('audit report', () => {
  const c = finding({ tier: 'needs-review', selector: '#c', fix: 'Add a focus style.' });
  const r = finding({ tier: 'likely', selector: '#r', wcag: ['1.4.3'], ruleId: 'visual/contrast' });
  const sk = finding({ tier: 'violation', selector: '#s', url: B });
  const open = finding({ tier: 'violation', selector: '#open', url: B });
  const build = () => {
    let s = sessionOf([c, r, sk, open]);
    s = applyVerdict(s, {
      findingId: c.id,
      verdict: 'confirmed',
      note: 'No ring <b>at all</b>',
      timeSpentMs: 2000,
    });
    s = applyVerdict(s, { findingId: r.id, verdict: 'rejected', timeSpentMs: 4000 });
    s = applyVerdict(s, { findingId: sk.id, verdict: 'skipped', timeSpentMs: 1000 });
    s = addManualFinding(
      s,
      createManualFinding({
        page: { url: B, state: 'default', viewport: 'desktop' },
        selector: '#chart',
        sc: '1.1.1',
        note: 'The chart has no text alternative.',
        tester: 'Sam Tester',
        now: NOW,
      }),
    );
    return recordRun(s, NOW, new Date(NOW.getTime() + 600_000));
  };

  it('lists confirmed, rejected, manual and open items and the criteria covered', () => {
    const a = buildAuditReport(build(), TOOL, NOW);
    expect(a.summary).toEqual({
      inScope: 4,
      issues: 2,
      confirmed: 1,
      manual: 1,
      rejected: 1,
      skipped: 1,
      notReviewed: 1,
      carried: 0,
    });
    expect(a.criteria.map((x) => [x.sc, x.issues, x.rejected])).toEqual([
      ['1.1.1', 1, 0],
      ['1.4.3', 0, 1],
      ['2.4.7', 1, 0],
    ]);
    expect(a.session).toMatchObject({
      tester: 'Sam Tester',
      totalTimeMs: 600_000,
      averageItemMs: 2333,
    });
    expect(a.rejected[0]?.finding.id).toBe(r.id); // rejected findings are kept
    expect(a.notReviewed.map((i) => i.finding.id)).toEqual([open.id]);
  });

  it('titles the audit by page, or by site and page count', () => {
    const src = { targets: [] as string[] } as unknown as AuditReport['source'];
    const t = (pages: string[]) => auditTitle({ source: src, scope: { pages } });
    expect(t(['https://a.test/x'])).toBe('Accessibility audit: https://a.test/x');
    expect(t(['https://a.test/x', 'https://a.test/y'])).toBe(
      'Accessibility audit: a.test (2 pages)',
    );
    expect(t(['https://a.test/x', 'https://b.test/y'])).toBe('Accessibility audit: 2 pages');
  });

  it('renders accessible, escaped, self-contained HTML', () => {
    const html = renderAuditHtml(buildAuditReport(build(), TOOL, NOW));
    expect(html).toMatch(/^<!DOCTYPE html>\n<html lang="en">/);
    expect(html).toContain('<h1>Accessibility audit: ');
    expect(html).toContain('No ring &lt;b&gt;at all&lt;/b&gt;');
    expect(html).not.toContain('<b>at all</b>');
    expect(html).toContain('<th scope="col">Success criterion</th>');
    expect(html).toContain('2.4.7 Focus Visible');
    expect(html).toContain('The chart has no text alternative.');
    expect(html).toContain('<dt>Status</dt><dd>Not reviewed</dd>');
    expect(html).not.toMatch(/<script|<link|src="http/);
    // Heading levels never skip.
    const levels = [...html.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
    levels.forEach((l, i) => i && expect(l - (levels[i - 1] as number)).toBeLessThanOrEqual(1));
  });
});

describe('store', () => {
  it('names the tester from the environment or the user name', () => {
    expect(defaultTester({ CLEAR_A11Y_TESTER: ' Ada ' })).toBe('Ada');
    expect(defaultTester({}).length).toBeGreaterThan(0);
  });

  it('saves, loads and writes calibration and audit files', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'review-')), 'test-session');
    const s = applyVerdict(sessionOf(), { findingId: finding().id, verdict: 'confirmed' });
    const file = await saveSession(dir, s);
    expect(isSessionPath(dir)).toBe(true);
    expect(isSessionPath(file)).toBe(true);
    expect(isSessionPath(join(dir, 'nope.json'))).toBe(false);
    expect((await loadSession(dir)).session).toEqual(s);
    expect((await loadSession(file)).dir).toBe(dir);
    const out = await writeSessionOutputs(dir, s, TOOL, NOW);
    expect(JSON.parse(await readFile(out.calibration, 'utf-8')).answers).toHaveLength(1);
    expect(JSON.parse(await readFile(out.auditJson, 'utf-8')).format).toBe('clear-a11y-audit');
    expect(await readFile(out.auditHtml, 'utf-8')).toContain('<!DOCTYPE html>');
  });

  it('refuses files that are not sessions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'review-'));
    await expect(loadSession(join(dir, 'missing.json'))).rejects.toThrow(/cannot read/);
  });
});

describe('overlay items and viewports', () => {
  it('describes a finding for the overlay, with its focus path', () => {
    const f = finding({
      tier: 'needs-review',
      evidence: {
        focusPath: [
          { index: 0, selector: '#a', rect: { x: 0, y: 0, width: 10, height: 10 } },
          { index: 1, selector: '#b', backward: true },
        ],
      },
    });
    const item = toOverlayItem({ finding: f }, 2, 5, 4, 'state note');
    expect(item).toMatchObject({
      findingId: f.id,
      position: 2,
      total: 5,
      pending: 4,
      tierLabel: 'Needs review',
      criteria: '2.4.7 Focus Visible (AA)',
      question: 'Can you see where focus is on this control?',
      stateNote: 'state note',
      focusPath: [
        { index: 0, selector: '#a' },
        { index: 1, selector: '#b', backward: true },
      ],
    });
    expect(toOverlayItem({ finding: finding({ wcag: [] }) }, 1, 1, 1).criteria).toBe(
      'Best practice',
    );
  });

  it('resolves viewport names', () => {
    expect(viewportFor('reflow')).toMatchObject({ width: 320 });
    expect(viewportFor('1024x700')).toEqual({ name: '1024x700', width: 1024, height: 700 });
    expect(viewportFor('weird')).toMatchObject({ name: 'desktop' });
  });
});
