import { isTerminal, type Job, type JobQueue } from '../types.js';
import type { DueSchedule, ScheduleRun, ScheduleStore } from './store.js';

export interface SchedulerDeps<TPayload, TConfig = unknown> {
  store: ScheduleStore<TConfig>;
  queue: Pick<JobQueue<TPayload, unknown>, 'enqueue' | 'get'>;
  /** Builds the job payload for a schedule (the server: targets + config + label). */
  toPayload(schedule: DueSchedule<TConfig>): TPayload;
  now?: () => Date;
  /** Attempts per job (a crashed worker's job is retried). Default 3. */
  maxAttempts?: number;
}

export interface TickResult {
  enqueued: ScheduleRun[];
  /** Schedules that came due but were not run, and why. */
  skipped: { scheduleId: string; reason: string }[];
}

/**
 * One scheduler pass: claims the schedules that are due (atomically, see `claimDue`) and enqueues
 * one scan job for each, recording the run. A schedule whose previous run is still queued or
 * running is skipped for this slot, so slow scans never pile up.
 */
export async function tickSchedules<TPayload, TConfig = unknown>(
  deps: SchedulerDeps<TPayload, TConfig>,
): Promise<TickResult> {
  const now = deps.now?.() ?? new Date();
  const out: TickResult = { enqueued: [], skipped: [] };
  for (const schedule of deps.store.claimDue(now)) {
    const [previous] = deps.store.listRuns(schedule.id, 1);
    if (previous) {
      const job: Job<TPayload, unknown> | undefined = await deps.queue.get(previous.jobId);
      if (job && !isTerminal(job.status)) {
        out.skipped.push({
          scheduleId: schedule.id,
          reason: 'the previous run is still in progress',
        });
        continue;
      }
    }
    const job = await deps.queue.enqueue(deps.toPayload(schedule), {
      maxAttempts: deps.maxAttempts ?? 3,
    });
    out.enqueued.push(
      deps.store.addRun({ scheduleId: schedule.id, jobId: job.id, scheduledFor: schedule.dueAt }),
    );
  }
  return out;
}

export interface SchedulerHandle {
  /** Runs a pass now (also used by tests). */
  tick(): Promise<TickResult>;
  stop(): Promise<void>;
}

/**
 * Runs `tickSchedules` every `intervalMs` (default 15 s) until stopped. Errors go to `onError`;
 * a failing pass never stops the loop.
 */
export function startScheduler<TPayload, TConfig = unknown>(
  deps: SchedulerDeps<TPayload, TConfig> & {
    intervalMs?: number;
    onError?: (err: unknown) => void;
    onTick?: (result: TickResult) => void;
  },
): SchedulerHandle {
  let running: Promise<TickResult> | undefined;
  let stopped = false;
  const tick = () => {
    running ??= tickSchedules(deps).finally(() => (running = undefined));
    return running;
  };
  const loop = () => {
    if (stopped) return;
    tick()
      .then((r) => deps.onTick?.(r))
      .catch((err: unknown) => deps.onError?.(err));
  };
  const timer = setInterval(loop, deps.intervalMs ?? 15_000);
  timer.unref?.();
  queueMicrotask(loop);
  return {
    tick,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running?.catch(() => undefined);
    },
  };
}
