import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createFinding,
  instanceKey,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import {
  applyVerdict,
  buildQueue,
  decideItem,
  type LiveReviewOptions,
  type LiveReviewResult,
} from '@clear-a11y/review';
import type {
  CalibrationAnswer,
  LiveReviewProgress,
  LiveReviewSummary,
  ReviewItem,
  ScanRecord,
  Target,
} from '../shared/api-types.js';
import { createHarness, stubFns, until, type Harness } from '../../test/support/services.js';
import { dispatchIpc } from './ipc.js';
import type { RunLiveReview } from './live-review.js';

async function call<T>(h: Harness, channel: string, payload?: unknown): Promise<T> {
  const res = await dispatchIpc(h.handlers, channel, payload);
  if (!res.ok) throw new Error(res.error);
  return res.value as T;
}

async function finishedScan(h: Harness, url = 'http://127.0.0.1:9/p'): Promise<string> {
  const target = await call<Target>(h, 'targets:add', {
    kind: 'url',
    value: url,
  });
  const [started] = await call<ScanRecord[]>(h, 'scans:start', { targetIds: [target.id] });
  const done = await until(async () => {
    const s = await call<ScanRecord>(h, 'scans:get', { id: started?.id });
    return s.status === 'succeeded' ? s : undefined;
  });
  return done.id;
}

/**
 * A stand-in for the review window: decides the first `decide` items in queue order (agree,
 * disagree, ...), saving after each one as the real overlay does, then reports how it ended.
 */
function fakeWindow(decide: number, reason: LiveReviewResult['reason'] = 'closed') {
  const calls: LiveReviewOptions[] = [];
  const run: RunLiveReview = async (options) => {
    calls.push(options);
    let session = options.session;
    const queue = buildQueue(session).filter((i) => !session.verdicts[i.finding.id]);
    for (const [n, item] of queue.slice(0, decide).entries()) {
      void options.onShow?.({
        item,
        position: n + 1,
        total: queue.length,
        page: undefined as never,
      });
      session = applyVerdict(session, {
        findingId: item.finding.id,
        verdict: n % 2 === 0 ? 'confirmed' : 'rejected',
        ...(n === 0 ? { note: 'Checked with a keyboard.' } : {}),
        timeSpentMs: 4000,
      });
      await options.save(session);
    }
    return { session, reason };
  };
  return { run, calls };
}

/** The same unnamed icon button in the header of five pages: one problem, five instances. */
function repeatedButtonResult(url: string): ScanResult {
  const findings = Array.from({ length: 5 }, (_, i) =>
    createFinding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: `${url}/p${i + 1}.html` },
      target: { selector: `#hdr-${i + 1} > button` },
      message: 'The button has no accessible name.',
      evidence: { html: '<button class="icon-btn"><svg></svg></button>' },
    }),
  );
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '2026-12-20T10:00:00.000Z',
    finishedAt: '2026-12-20T10:00:05.000Z',
    targets: [url],
    pages: findings.map((f) => ({ url: f.page.url, viewport: 'desktop', states: ['default'] })),
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

describe('live review from the desktop app', () => {
  let h: Harness;
  afterEach(async () => h?.close());

  it('reviews a finished scan in a window, stores verdicts as calibration data and writes the audit', async () => {
    const win = fakeWindow(3);
    h = await createHarness({ liveReview: win.run, exists: () => true, startWorker: true });
    const scanId = await finishedScan(h);

    const summary = await call<LiveReviewSummary>(h, 'review:live', { scanId });
    expect(summary).toMatchObject({
      scanId,
      reason: 'closed',
      confirmed: 2,
      rejected: 1,
      skipped: 0,
      pending: 1,
      manual: 0,
      // A fresh data folder: nothing to carry from.
      carried: 0,
    });
    // A real, visible window by default, with the installed browser and the settings' config.
    expect(win.calls[0]?.headless).toBe(false);
    expect(win.calls[0]?.executablePath).toBe(join(h.dir, 'no-browser', 'chrome'));
    expect(win.calls[0]?.config).toMatchObject({ crawl: { enabled: false } });

    // Session and audit live under <dataDir>/review/<scan id>/.
    expect(summary.sessionDir).toBe(join(h.dir, 'data', 'review', scanId));
    expect(await readFile(summary.auditHtml, 'utf-8')).toContain('<h1>Accessibility audit: ');
    const session = JSON.parse(await readFile(join(summary.sessionDir, 'session.json'), 'utf-8'));
    expect(Object.keys(session.verdicts)).toHaveLength(3);

    // Every verdict is a calibration row with the verdict and the question-convention answer.
    const rows = await h.services.calibration.list();
    expect(rows).toHaveLength(3);
    const byVerdict = (v: CalibrationAnswer['verdict']) => rows.filter((r) => r.verdict === v);
    expect(byVerdict('confirmed').every((r) => r.answer === 'no' && r.scanId === scanId)).toBe(
      true,
    );
    expect(byVerdict('rejected').every((r) => r.answer === 'yes')).toBe(true);
    expect(rows.find((r) => r.note)?.note).toBe('Checked with a keyboard.');
    // Tiers are what the scan said, never changed by a verdict.
    const findings = await call<{ id: string; tier: string }[]>(h, 'findings:list', { scanId });
    for (const r of rows) {
      expect(r.tierAtTime).toBe(findings.find((f) => f.id === r.findingId)?.tier);
    }

    // Needs-review items decided live show up as answered in the Review questions view.
    const queue = await call<ReviewItem[]>(h, 'review:queue', { scanId });
    expect(queue.filter((i) => i.answer).length).toBe(
      rows.filter((r) => r.tierAtTime === 'needs-review').length,
    );

    const progress = h.events
      .filter((e) => e.channel === 'review:progress')
      .map((e) => e.data as LiveReviewProgress);
    expect(progress[0]).toMatchObject({ scanId, phase: 'opening' });
    expect(progress.some((p) => p.phase === 'item' && p.position === 1 && p.total === 4)).toBe(
      true,
    );
    expect(progress.filter((p) => p.phase === 'saved')).toHaveLength(3);
    expect(progress.at(-1)).toMatchObject({ phase: 'finished' });
  });

  it('reports verdict counts once per run end, and only when an endpoint is set', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: 201 });
    };
    let reported = 0;
    h = await createHarness({
      liveReview: fakeWindow(3).run,
      exists: () => true,
      fetch,
      onReviewReported: () => (reported += 1),
    });
    const scanId = await finishedScan(h);

    await call(h, 'review:live', { scanId });
    await vi.waitFor(() => expect(reported).toBe(1));
    expect(sent).toEqual([]);

    await call(h, 'settings:set', {
      analytics: { endpoint: 'https://a11y.example.com/runs', repo: 'acme/web' },
    });
    await call(h, 'review:live', { scanId });
    await vi.waitFor(() => expect(reported).toBe(2));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('https://a11y.example.com/runs');
    // The second run resumes the session: only its own verdict (the one item left) is reported.
    expect(sent[0]?.body).toMatchObject({
      source: 'desktop',
      review: { confirmed: 1, rejected: 0, skipped: 0, manual: 0 },
      findings: [],
    });
  });

  it('resumes the same session for the same scan', async () => {
    const win = fakeWindow(1);
    h = await createHarness({ liveReview: win.run, exists: () => true });
    const scanId = await finishedScan(h);
    await call(h, 'review:live', { scanId });
    const second = await call<LiveReviewSummary>(h, 'review:live', { scanId });
    expect(win.calls[1]?.session.id).toBe(win.calls[0]?.session.id);
    expect(Object.keys(win.calls[1]?.session.verdicts ?? {})).toHaveLength(1);
    expect(second.pending).toBe(2);
    // Resuming carries nothing: the verdict is the session's own.
    expect(second.carried).toBe(0);
    expect(await h.services.calibration.list()).toHaveLength(2);
  });

  it('carries verdicts from an earlier review of the same pages into a new scan’s review', async () => {
    const win = fakeWindow(3);
    h = await createHarness({ liveReview: win.run, exists: () => true });
    const firstScan = await finishedScan(h);
    await call(h, 'review:live', { scanId: firstScan });
    const firstSession = win.calls[0]?.session.id as string;

    // A new scan of the same page finds the same problems with the same evidence.
    const secondScan = await finishedScan(h);
    expect(secondScan).not.toBe(firstScan);
    const summary = await call<LiveReviewSummary>(h, 'review:live', { scanId: secondScan });

    // The three earlier verdicts are filled in and not asked again; the fourth item is.
    const started = win.calls[1]?.session;
    expect(started?.id).not.toBe(firstSession);
    const carried = Object.values(started?.verdicts ?? {});
    expect(carried).toHaveLength(3);
    expect(carried.every((v) => v.carried?.session === firstSession)).toBe(true);
    expect(summary).toMatchObject({ scanId: secondScan, carried: 3, pending: 0 });
    expect(summary.confirmed + summary.rejected).toBe(4);

    const opening = h.events
      .filter((e) => e.channel === 'review:progress')
      .map((e) => e.data as LiveReviewProgress)
      .filter((p) => p.scanId === secondScan && p.phase === 'opening');
    expect(opening[0]?.message).toMatch(
      /^Opening a browser window to review 1 finding\(s\)\. 3 verdicts carried from an earlier review of these pages/,
    );

    // Carried verdicts are not stored again (they were counted for the first scan); the new one is.
    const rows = await h.services.calibration.list();
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.scanId === firstScan)).toHaveLength(3);
    expect(rows.filter((r) => r.scanId === secondScan)).toHaveLength(1);
    // The audit report says where they came from.
    const audit = JSON.parse(await readFile(join(summary.sessionDir, 'audit.json'), 'utf-8'));
    expect(audit.summary.carried).toBe(3);
  });

  it('does not carry from a review of other pages', async () => {
    const win = fakeWindow(2);
    h = await createHarness({ liveReview: win.run, exists: () => true });
    await call(h, 'review:live', { scanId: await finishedScan(h) });
    const other = await finishedScan(h, 'http://127.0.0.1:9/other');
    const summary = await call<LiveReviewSummary>(h, 'review:live', { scanId: other });
    expect(Object.keys(win.calls[1]?.session.verdicts ?? {})).toEqual([]);
    expect(summary.carried).toBe(0);
  });

  it('stores the group marker and drops the answers a disagreeing spot-check withdrew', async () => {
    let during: CalibrationAnswer[] = [];
    let key = '';
    const run: RunLiveReview = async (options) => {
      let session = options.session;
      const [first] = buildQueue(session);
      const rep = first?.finding as Finding;
      key = instanceKey(rep);
      // Agree for the whole group, then spot-check two instances.
      session = decideItem(session, {
        findingId: rep.id,
        verdict: 'confirmed',
        mode: 'spot-check',
        random: () => 0.999,
      }).session;
      await options.save(session);
      during = await h.services.calibration.list();
      // The first spot-check disagrees: the group verdict is withdrawn from the unseen instances.
      const check = session.groups?.[key]?.spotChecks[0] as string;
      session = decideItem(session, { findingId: check, verdict: 'rejected' }).session;
      await options.save(session);
      return { session, reason: 'closed' };
    };
    h = await createHarness({
      liveReview: run,
      exists: () => true,
      fns: stubFns({ result: repeatedButtonResult }),
    });
    const scanId = await finishedScan(h);
    await call(h, 'review:live', { scanId });

    // After the group decision: the representative and two applied answers with the marker.
    expect(during).toHaveLength(3);
    expect(during.filter((r) => r.appliedFromGroup === key)).toHaveLength(2);
    expect(during.filter((r) => r.appliedFromGroup === undefined)).toHaveLength(1);

    // After the spot-check: only what the tester judged is left, as in the session's own export.
    const rows = await h.services.calibration.list();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.appliedFromGroup === undefined)).toBe(true);
    expect(rows.map((r) => r.verdict).sort()).toEqual(['confirmed', 'rejected']);
    const exported = JSON.parse(
      await readFile(join(h.dir, 'data', 'review', scanId, 'calibration.json'), 'utf-8'),
    );
    expect(exported.answers.map((a: CalibrationAnswer) => a.findingId).sort()).toEqual(
      rows.map((r) => r.findingId).sort(),
    );
  });

  it('allows one live review at a time', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const run: RunLiveReview = async (o) => {
      await gate;
      return { session: o.session, reason: 'closed' };
    };
    h = await createHarness({ liveReview: run, exists: () => true });
    const scanId = await finishedScan(h);
    const first = call(h, 'review:live', { scanId });
    await until(async () => h.services.liveReview.active === scanId);
    await expect(call(h, 'review:live', { scanId })).rejects.toThrow(/already open/);
    release();
    await first;
    expect(h.services.liveReview.active).toBeUndefined();
  });

  it('refuses without the browser, without a runner and for unknown scans', async () => {
    h = await createHarness({ liveReview: fakeWindow(0).run });
    const scanId = await finishedScan(h);
    await expect(call(h, 'review:live', { scanId })).rejects.toThrow(/not installed/);
    await expect(
      call(h, 'review:live', { scanId: '00000000-0000-4000-8000-000000000000' }),
    ).rejects.toThrow();
    await expect(call(h, 'review:live', { scanId: 'not-an-id' })).rejects.toThrow(
      /Invalid request/,
    );
    await h.close();
    h = await createHarness({ exists: () => true });
    const other = await finishedScan(h);
    await expect(call(h, 'review:live', { scanId: other })).rejects.toThrow(/not available/);
  });
});
