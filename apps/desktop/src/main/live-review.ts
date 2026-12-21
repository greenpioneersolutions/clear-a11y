import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ClearA11yConfigInput, ScanResult } from '@clear-a11y/core';
import {
  calibrationChanges,
  carryVerdicts,
  createSession,
  defaultTester,
  findEarlierSessions,
  loadSession,
  saveSession,
  sessionStats,
  SESSION_FILE,
  writeSessionOutputs,
  type CarrySummary,
  type LiveReviewOptions,
  type LiveReviewResult,
  type ReviewSession,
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

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What carrying verdicts forward did, for the progress line. Empty when nothing was carried. */
export function carryMessage(summary: CarrySummary | undefined): string {
  if (!summary || (!summary.carried && !summary.askedAgain && !summary.groups)) return '';
  const carried = summary.carried
    ? `${plural(summary.carried, 'verdict')} carried from an earlier review of these pages: nothing ${summary.carried === 1 ? 'it depends' : 'they depend'} on has changed. Go back with Previous in the review window to see or change ${summary.carried === 1 ? 'it' : 'them'}.`
    : '';
  const groups = summary.groups
    ? `${plural(summary.groups, 'group answer')} carried for problems repeated across pages, filling in ${plural(summary.groupApplied, 'more verdict')}. Use Ask the group again on the group's item to undo one.`
    : '';
  const again = summary.askedAgain
    ? `${plural(summary.askedAgain, 'question')} asked again because the evidence changed; the earlier verdict is shown with each.`
    : '';
  return [carried, groups, again].filter(Boolean).join(' ');
}

/**
 * Live review from the desktop app: opens the scan's pages in a real browser window with the
 * guided review overlay (`@clear-a11y/review`). One review at a time. The session is kept per scan
 * under `<dataDir>/review/<scan id>/`, so starting again resumes it. A new session carries the
 * verdicts of earlier sessions of the same pages whose evidence has not changed (#178), as
 * `clear-a11y review` does. Every verdict given in the session is also stored in the app's
 * calibration data, with the same finding id and scan id the Review questions view uses, so both
 * views agree; answers the session withdraws (a disagreeing spot-check, #177) are dropped again.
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
      let carried: CarrySummary | undefined;
      if (existsSync(join(dir, SESSION_FILE))) {
        // Resuming: verdicts are carried only when a session starts (as in the CLI).
        ({ session } = await loadSession(dir));
      } else {
        const result = await o.result(scanId);
        session = createSession({
          result,
          reportPath: `scan ${scanId}`,
          tester: defaultTester(o.env),
        });
        const earlier = await findEarlierSessions(o.root, session);
        if (earlier.sessions.length) {
          const out = carryVerdicts(
            session,
            earlier.sessions,
            result.retest ? { retest: result.retest } : {},
          );
          session = out.session;
          carried = out.summary;
        }
        await saveSession(dir, session);
      }
      // The session as the calibration store last saw it: verdicts in it (resumed or carried) are
      // stored already, or belong to the session that gave them.
      let stored = session;
      const toCalibration = async (s: ReviewSession) => {
        const changes = calibrationChanges(stored, s, scanId, o.appVersion);
        for (const answer of changes.withdrawn) await o.calibration.withdraw(answer);
        for (const answer of changes.save) await o.calibration.save(answer);
        stored = s;
      };
      const pending = sessionStats(session).pending;
      const opening = pending
        ? `Opening a browser window to review ${pending} finding(s).`
        : 'Opening a browser window. Every finding already has a verdict.';
      progress({
        phase: 'opening',
        message: [opening, carryMessage(carried)].filter(Boolean).join(' '),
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
        carried: st.carried,
        totalTimeMs: st.totalTimeMs,
        sessionDir: dir,
        auditHtml: written.auditHtml,
      };
      progress({
        phase: 'finished',
        message:
          `Live review ended: ${st.confirmed} confirmed, ${st.rejected} rejected, ${st.skipped} skipped, ${st.pending} not reviewed, ${st.manual} logged by you.` +
          (st.carried
            ? ` ${st.carried} of the decisions were carried from an earlier review.`
            : ''),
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
