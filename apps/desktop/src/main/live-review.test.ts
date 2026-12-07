import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  applyVerdict,
  buildQueue,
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
import { createHarness, until, type Harness } from '../../test/support/services.js';
import { dispatchIpc } from './ipc.js';
import type { RunLiveReview } from './live-review.js';

async function call<T>(h: Harness, channel: string, payload?: unknown): Promise<T> {
  const res = await dispatchIpc(h.handlers, channel, payload);
  if (!res.ok) throw new Error(res.error);
  return res.value as T;
}

async function finishedScan(h: Harness): Promise<string> {
  const target = await call<Target>(h, 'targets:add', {
    kind: 'url',
    value: 'http://127.0.0.1:9/p',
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
    expect(await h.services.calibration.list()).toHaveLength(2);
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
