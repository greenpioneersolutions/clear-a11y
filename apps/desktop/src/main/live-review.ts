import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ClearA11yConfigInput, ScanResult } from '@clear-a11y/core';
import {
  createSession,
  defaultTester,
  loadSession,
  saveSession,
  sessionStats,
  SESSION_FILE,
  toCalibrationAnswer,
  writeSessionOutputs,
  type LiveReviewOptions,
  type LiveReviewResult,
  type ReviewSession,
  type Verdict,
} from '@clear-a11y/review';
import type { LiveReviewProgress, LiveReviewSummary } from '../shared/api-types.js';
import type { CalibrationStore } from './calibration.js';

/** `runLiveReview` from `@clear-a11y/review`, injected so tests run without a browser window. */
export type RunLiveReview = (options: LiveReviewOptions) => Promise<LiveReviewResult>;

export class LiveReviewError extends Error {}

export interface LiveReviewServiceOptions {
  /** `<dataDir>/review`: one folder per scan (`<scan id>/session.json`, audit files). */
  root: string;
  appVersion: string;
  run?: RunLiveReview;
  calibration: CalibrationStore;
  /** The finished scan's result. */
  result(scanId: string): Promise<ScanResult>;
  /** Scan config from the settings (crawl, AI provider). */
  config(): Promise<ClearA11yConfigInput>;
  /** Playwright's Chromium, or undefined when it is not installed. */
  executablePath(): string | undefined;
  onProgress(progress: LiveReviewProgress): void;
  /**
   * Called once when a review run ends, with the final session and the session as it was when
   * the run started. Not awaited: sending analytics must never delay closing the review window.
   * Must not throw.
   */
  onRunEnd?(session: ReviewSession, before: ReviewSession): void;
  env?: Record<string, string | undefined>;
  /** Tests only: run without a window. */
  headless?: boolean;
}

const sameVerdict = (a: Verdict | undefined, b: Verdict) =>
  !!a && a.verdict === b.verdict && a.decidedAt === b.decidedAt && a.note === b.note;

/**
 * Live review from the desktop app: opens the scan's pages in a real browser window with the
 * guided review overlay (`@clear-a11y/review`). One review at a time. The session is kept per scan
 * under `<dataDir>/review/<scan id>/`, so starting again resumes it. Every verdict is also stored
 * in the app's calibration data, with the same finding id and scan id the Review questions view
 * uses, so both views agree.
 */
export class LiveReviewService {
  private running: string | undefined;

  constructor(private readonly options: LiveReviewServiceOptions) {}

  get active(): string | undefined {
    return this.running;
  }

  dirFor(scanId: string): string {
    return join(this.options.root, scanId);
  }

  async start(scanId: string): Promise<LiveReviewSummary> {
    const o = this.options;
    if (!o.run) throw new LiveReviewError('Live review is not available in this build.');
    if (this.running) {
      throw new LiveReviewError(
        'A live review is already open. Finish it or close its browser window first.',
      );
    }
    const executablePath = o.executablePath();
    if (!executablePath) {
      throw new LiveReviewError(
        'The browser for scanning is not installed. Install it in Settings, then try again.',
      );
    }
    this.running = scanId;
    const dir = this.dirFor(scanId);
    const progress = (p: Omit<LiveReviewProgress, 'scanId'>) => o.onProgress({ scanId, ...p });
    try {
      let session: ReviewSession;
      if (existsSync(join(dir, SESSION_FILE))) {
        ({ session } = await loadSession(dir));
      } else {
        session = createSession({
          result: await o.result(scanId),
          reportPath: `scan ${scanId}`,
          tester: defaultTester(o.env),
        });
        await saveSession(dir, session);
      }
      const stored = new Map<string, Verdict>(Object.entries(session.verdicts));
      const toCalibration = async (s: ReviewSession) => {
        for (const finding of s.findings) {
          const verdict = s.verdicts[finding.id];
          if (!verdict || sameVerdict(stored.get(finding.id), verdict)) continue;
          await o.calibration.save(toCalibrationAnswer(finding, verdict, scanId, o.appVersion));
          stored.set(finding.id, verdict);
        }
      };
      const pending = sessionStats(session).pending;
      progress({
        phase: 'opening',
        message: pending
          ? `Opening a browser window to review ${pending} finding(s).`
          : 'Opening a browser window. Every finding already has a verdict.',
      });
      const out = await o.run({
        session,
        save: async (s) => {
          await saveSession(dir, s);
          await toCalibration(s);
          const st = sessionStats(s);
          progress({
            phase: 'saved',
            message: `Saved. ${st.confirmed} confirmed, ${st.rejected} rejected, ${st.skipped} skipped, ${st.pending} left.`,
          });
        },
        headless: o.headless === true,
        executablePath,
        config: await o.config(),
        onShow: ({ position, total, item }) =>
          progress({
            phase: 'item',
            position,
            total,
            message: `Item ${position} of ${total} is on screen: ${item.finding.ruleId}.`,
          }),
      });
      await saveSession(dir, out.session);
      await toCalibration(out.session);
      const written = await writeSessionOutputs(dir, out.session, {
        name: 'clear-a11y desktop',
        version: o.appVersion,
      });
      try {
        o.onRunEnd?.(out.session, session);
      } catch {
        // A reporting hook must never break the review.
      }
      const st = sessionStats(out.session);
      const summary: LiveReviewSummary = {
        scanId,
        reason: out.reason,
        confirmed: st.confirmed,
        rejected: st.rejected,
        skipped: st.skipped,
        pending: st.pending,
        manual: st.manual,
        totalTimeMs: st.totalTimeMs,
        sessionDir: dir,
        auditHtml: written.auditHtml,
      };
      progress({
        phase: 'finished',
        message: `Live review ended: ${st.confirmed} confirmed, ${st.rejected} rejected, ${st.skipped} skipped, ${st.pending} not reviewed, ${st.manual} logged by you.`,
      });
      return summary;
    } catch (err) {
      progress({
        phase: 'failed',
        message: `Live review stopped: ${err instanceof Error ? err.message : String(err)}`,
      });
      throw err;
    } finally {
      this.running = undefined;
    }
  }
}
