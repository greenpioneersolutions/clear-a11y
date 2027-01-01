# @clear-a11y/queue

A small job queue for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) scans: one interface, three implementations.

| Implementation                      | Needs                                           | Use it for                                                 |
| ----------------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| `createMemoryQueue()`               | nothing                                         | tests, or as a fallback when no file can be written        |
| `createSqliteQueue({ path })`       | Node ≥ 22.13 (built-in `node:sqlite`)           | one machine: a laptop, a single container, the desktop app |
| `createBullQueue({ url })` (BullMQ) | Redis, plus the `bullmq` and `ioredis` packages | several workers or containers sharing one queue            |

The SQLite queue uses Node's built-in `node:sqlite`: no native addon to compile and nothing downloaded at install time, so it works offline. `bullmq` and `ioredis` are optional peer dependencies, loaded only when you create a BullMQ queue.

## Install

```sh
npm install @clear-a11y/queue
# only for the BullMQ queue:
npm install bullmq ioredis
```

## Example

```ts
import { createSqliteQueue, processJobs, waitForJob } from '@clear-a11y/queue';

const queue = await createSqliteQueue<{ url: string }, { findings: number }>({
  path: '.clear-a11y/queue.db',
});

const job = await queue.enqueue({ url: 'https://example.com/' }, { maxAttempts: 3 });

const worker = processJobs(
  queue,
  async (job, ctx) => {
    await ctx.report({ done: 0, total: 1, message: job.payload.url });
    // ... do the work; ctx.signal aborts when the job is cancelled
    return { findings: 3 };
  },
  { concurrency: 2 },
);

console.log(await waitForJob(queue, job.id)); // { status: 'succeeded', result: { findings: 3 }, ... }
await worker.stop();
await queue.close();
```

## The interface

```ts
interface JobQueue<TPayload, TResult> {
  readonly kind: string; // 'memory' | 'sqlite' | 'bullmq'
  enqueue(payload, opts?: { maxAttempts?: number }): Promise<Job>;
  get(id): Promise<Job | undefined>;
  list(opts?: { status?: JobStatus; limit?: number }): Promise<Job[]>; // newest first
  claim(workerId): Promise<Job | undefined>; // atomic, oldest queued job first
  heartbeat(id, progress?): Promise<{ cancelled: boolean }>;
  complete(id, result): Promise<Job | undefined>;
  fail(id, error, opts?: { retry?: boolean }): Promise<Job | undefined>;
  cancel(id): Promise<Job | undefined>;
  recoverStale(staleAfterMs): Promise<number>;
  subscribe(listener): () => void; // events from this instance only
  close(): Promise<void>;
}
```

A `Job` has `id`, `status` (`queued`, `running`, `succeeded`, `failed`, `cancelled`), `payload`, `result?`, `error?`, `progress?` (`{ done, total, message? }`), `attempts`, `maxAttempts`, `workerId?` and ISO timestamps (`createdAt`, `updatedAt`, `startedAt?`, `finishedAt?`).

Rules every implementation follows (checked by the shared contract suite):

- **Claims are atomic and FIFO.** Two workers never get the same job.
- **`attempts` counts claims.** `fail(id, error, { retry: true })` re-queues the job while `attempts < maxAttempts`; otherwise it stays `failed`.
- **Cancel** moves a queued or running job to `cancelled`. A running worker learns about it from `heartbeat` (`{ cancelled: true }`); its later `complete` or `fail` is ignored. Finished jobs are left alone.
- **Crashed workers.** `recoverStale(ms)` re-queues running jobs whose last heartbeat is older than `ms`, or fails them (`error` explains) when they are out of attempts. The SQLite queue runs it when it opens (`recoverStaleAfterMs`, default 30 s); `processJobs` runs it periodically. BullMQ uses its own stalled-job checker instead (lock duration `lockDurationMs`).
- **Results should be small.** Store a summary or a reference in `result`; keep large blobs (full reports, screenshots) in files or object storage.

`processJobs(queue, handler, options)` is the worker loop: it claims jobs, heart-beats while the handler runs (`heartbeatMs`, default 5 s), passes `ctx.report(progress)` and an abort `ctx.signal`, and calls `complete`/`fail`. Options: `concurrency`, `signal`, `pollIntervalMs`, `retryOnError`, `recoverStaleAfterMs`, `onError`. `waitForJob(queue, id)` polls until a job finishes and works across processes.

## SQLite details

- WAL mode, `busy_timeout` 5 s, one `UPDATE ... RETURNING` per claim, so several processes can share one file.
- Schema migrations are versioned with `PRAGMA user_version`; a database written by a newer version of this package is refused.
- `name` lets one file hold several queues. `path: ':memory:'` works for tests.

## Scan jobs

The Clear A11Y server queues two kinds of scan job. `AnyScanJobPayloadSchema` (Zod) accepts both; `parseScanJobPayload(input)` validates one and throws a `ZodError` naming the wrong field.

- **URL scans** (`ScanJobPayloadSchema`, also exported as `UrlScanJobPayloadSchema`): `kind: "url"` or no `kind` at all (jobs queued before app scans existed have none), `targets` (absolute http(s) URLs, 1 to 100), an optional `config` and an optional `label`.
- **Native app scans** (`AppScanJobPayloadSchema`, [ADR 0028](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/adr/0028-native-app-scanning.md)): `kind: "app"`, `appId` (an Android package name or iOS bundle id such as `com.example.shop`, checked by `AppIdSchema`), an optional `app` (a build to install first: `.apk`, `.app` or `.ipa`), an optional `platform` (`android` or `ios`), optional `screens` (deep links such as `myapp://settings`, at most 100, checked by `DeepLinkSchema`, which refuses `javascript:`, `data:`, `file:`, `vbscript:` and `blob:` links), and the same optional `config` and `label`. Without `screens`, the screen shown after launch is scanned. The worker puts these fields into `config.native`.

```ts
import { parseScanJobPayload, isAppScanJobPayload, scanJobTargets } from '@clear-a11y/queue';

const payload = parseScanJobPayload({
  kind: 'app',
  appId: 'com.example.shop',
  platform: 'android',
  screens: ['myapp://home', 'myapp://settings'],
});
isAppScanJobPayload(payload); // true
scanJobTargets(payload); // ['app://com.example.shop']
```

In both kinds, `config` is the `clear-a11y.config.json` shape, validated by `ConfigSchema` from `@clear-a11y/core` (unknown top-level keys refused) and stored as given; defaults are applied when the job runs. Both schemas are strict: unknown fields are refused. `isAppScanJobPayload(payload)` tells the two apart, and `scanJobTargets(payload)` gives what a job list shows: the URLs, or `app://<appId>`. These schemas check shape only: the server adds its own policy on top (for example, it refuses `app` because it names a file on the server). `ScanJobResult` is the summary a scan job stores (`resultRef`, `summary`, `pages`, `errors`).

## Schedules

Recurring jobs on cron, stored in SQLite next to the queue (separate tables, same file works):

```ts
import { createScheduleStore, startScheduler } from '@clear-a11y/queue';

const schedules = await createScheduleStore({ path: './clear-a11y.db' });
schedules.create({ targets: ['https://staging.example.com/'], cron: '0 2 * * *' });

const scheduler = startScheduler({
  store: schedules,
  queue, // any JobQueue
  toPayload: (s) => ({ targets: s.targets, label: `schedule: ${s.name ?? s.id}` }),
});
// later
await scheduler.stop();
schedules.close();
```

- `parseCron`/`nextRun` handle five-field expressions and `@daily`-style macros, in UTC (Vixie semantics when both day fields are set). `shortestInterval` lets a caller enforce a minimum gap.
- `claimDue` takes every due schedule and moves its next run forward in one `UPDATE ... RETURNING`, so several schedulers sharing the file never start the same run. A schedule that missed several run times runs once.
- `tickSchedules` skips a schedule while its previous run's job is still queued or running.
- Run history (`addRun`, `listRuns`, `lastSucceeded`, `finishRun`, `setWebhookResult`) keeps what the caller needs to compare each run with the previous one.

## Testing your own implementation

```ts
import { runQueueContract } from '@clear-a11y/queue/testing';

runQueueContract('my queue', () => createMyQueue(), {
  reopen: async (q) => {
    await q.close();
    return createMyQueue();
  }, // if it persists
});
```

The contract suite needs Vitest (an optional peer dependency). The BullMQ suite in this repository runs against real Redis only when `REDIS_URL` is set and is skipped otherwise; a fake BullMQ covers the adapter's mapping without Redis.

See the [self-hosting guide](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/self-hosting.md) for how the server uses this package.

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (self-hosting guide, server API)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/queue
