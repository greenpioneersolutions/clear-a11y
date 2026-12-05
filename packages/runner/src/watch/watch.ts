import { watch as fsWatch } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { silentLogger, type Logger } from '@clear-a11y/browser';
import {
  diffScans,
  resolveConfig,
  type ClearA11yConfigInput,
  type RunDiff,
  type ScanResult,
} from '@clear-a11y/core';
import {
  allTargets,
  detectRepo,
  planDevServer,
  resolveRepoConfig,
  startDevServer,
  targetsForChanges,
  type RouteMap,
  type RunningDevServer,
} from '@clear-a11y/repo';
import { createScanner, scanUrls, type Scanner, type ScannerOptions } from '../scan.js';
import { createChangeBatcher, isWatchedPath, trimTrailingSlashes, type Timers } from './changes.js';
import { assertLoopbackUrl, WatchTargetError } from './loopback.js';
import { WatchState } from './state.js';

/** Watches a folder; calls `onChange` with paths relative to it. Returns a function that stops. */
export type FileWatcher = (
  dir: string,
  onChange: (relativePath: string) => void,
  onError: (err: Error) => void,
) => () => void;

/** `fs.watch` with `recursive: true` (macOS, Windows and Linux on Node 20+). */
export const nodeFileWatcher: FileWatcher = (dir, onChange, onError) => {
  const watcher = fsWatch(dir, { recursive: true }, (_event, filename) => {
    if (filename) onChange(String(filename).split(sep).join('/'));
  });
  watcher.on('error', onError);
  return () => watcher.close();
};

export interface WatchOptions {
  /** Repo root. Changed files are mapped relative to it. */
  root: string;
  /** Base URL of a dev server already running on this machine. Required unless `boot`. */
  url?: string;
  /** Start the repo's dev script (runs the repo's code; opt-in, like `scan --boot`). */
  boot?: boolean;
  /** Source globs -> routes (the same route map as the GitHub Action). */
  routes?: RouteMap;
  /**
   * Routes scanned at start (together with every route in the route map), and again when a change
   * maps to no route. Default `["/"]`.
   */
  fallbackRoutes?: readonly string[];
  /** Map Next.js app/ and pages/ files to routes. Default: on when Next.js is detected. */
  nextjs?: boolean;
  /** Repo-relative folders to watch. Default: the detected source folders, else the whole repo. */
  watchDirs?: readonly string[];
  /** Quiet time after the last change before a re-scan starts. Default 300 ms. */
  debounceMs?: number;
  /** Scan configuration (engines, viewports, timeouts). Crawling is always off in watch mode. */
  config?: ClearA11yConfigInput;
  /** Only these engine keys. */
  only?: readonly string[];
  /** Repo-relative folders never watched (the report folder), on top of build output and dot-folders. */
  ignore?: readonly string[];
  log?: Logger;
  /** Every step, for the terminal (or JSON lines). */
  onEvent?: (event: WatchEvent) => void;
  /** Stops watching. */
  signal?: AbortSignal;
  /** Test seams. */
  watcher?: FileWatcher;
  timers?: Timers;
  scanner?: (options: ScannerOptions) => Promise<Scanner>;
}

export type WatchEvent =
  | {
      type: 'ready';
      baseUrl: string;
      booted: boolean;
      watching: string[];
      routes: string[];
      notes: string[];
    }
  | { type: 'scanning'; files: string[]; urls: string[]; notes: string[]; unmapped: string[] }
  | {
      type: 'scanned';
      /** Files that triggered the run (empty for the first scan). */
      files: string[];
      urls: string[];
      /** URLs scanned for the first time in this run (their findings show as new). */
      firstScan: string[];
      result: ScanResult;
      diff: RunDiff;
      /** Everything seen so far, latest scan of each URL. */
      state: ScanResult;
      durationMs: number;
    }
  | { type: 'skipped'; files: string[]; notes: string[]; unmapped: string[] }
  | { type: 'error'; message: string };

export interface WatchHandle {
  baseUrl: string;
  /** Resolves when watching stopped. */
  done: Promise<void>;
  /** Re-scans as if these files changed (or the fallback routes with no files). */
  trigger(files?: readonly string[]): Promise<void>;
  /** Waits until no scan is running or queued. */
  idle(): Promise<void>;
  stop(): Promise<void>;
}

export const DEFAULT_DEBOUNCE_MS = 300;

/**
 * Watch mode: watches the repo's source files and, after each burst of changes, re-scans only the
 * routes those files map to (route map, Next.js conventions, else the fallback routes) on a dev
 * server on this machine, then reports what is new and what is fixed since the last scan of those
 * routes. Refuses non-loopback URLs. One browser stays open between runs; changes that arrive
 * during a scan are batched into the next one.
 */
export async function watchRepo(options: WatchOptions): Promise<WatchHandle> {
  const root = resolve(options.root);
  const log = options.log ?? silentLogger;
  const emit = (event: WatchEvent) => {
    try {
      options.onEvent?.(event);
    } catch {
      // An observer must not stop the watcher.
    }
  };
  if (!options.url && !options.boot)
    throw new WatchTargetError(
      'Pass the URL of your running dev server (--url http://localhost:3000/), or --boot to start it.',
    );
  if (options.url) assertLoopbackUrl(options.url);

  const detection = await detectRepo(root);
  const nextjs = options.nextjs ?? detection.frameworks.includes('next');
  const fallbackRoutes = options.fallbackRoutes?.length ? [...options.fallbackRoutes] : ['/'];
  const repoConfig = resolveRepoConfig(
    (options.config as { repo?: unknown } | undefined)?.repo ?? {},
  );

  let server: RunningDevServer | undefined;
  const readyNotes: string[] = [];
  if (options.boot) {
    const plan = await planDevServer(root, detection, { script: repoConfig.bootScript });
    readyNotes.push(...plan.notes);
    server = await startDevServer(root, plan, { timeoutMs: repoConfig.bootTimeoutMs, log });
  }
  let scanner: Scanner | undefined;
  try {
    const baseUrl = assertLoopbackUrl(server?.url ?? (options.url as string));
    const config: ClearA11yConfigInput = {
      ...options.config,
      crawl: { ...(options.config?.crawl ?? {}), enabled: false },
      targets: [],
    };
    resolveConfig(config); // fail early on a bad config, before anything is watched
    scanner = await (options.scanner ?? createScanner)({
      config,
      ...(options.only ? { only: options.only } : {}),
      log,
    });
    return start(baseUrl, scanner, server);
  } catch (err) {
    await scanner?.close().catch(() => undefined);
    await server?.stop();
    throw err;
  }

  function start(baseUrl: string, scanner: Scanner, server: RunningDevServer | undefined) {
    const state = new WatchState();
    const watchDirs = (
      options.watchDirs?.length
        ? options.watchDirs
        : detection.sourceDirs.length
          ? detection.sourceDirs
          : ['.']
    ).map((d) => trimTrailingSlashes(d.replace(/\\/g, '/')) || '.');
    const ignore = (options.ignore ?? []).map((d) =>
      isAbsolute(d) ? relative(root, d).split(sep).join('/') : d,
    );
    let queue: Promise<void> = Promise.resolve();
    let queued = 0;
    let stopped = false;
    let resolveDone: () => void = () => undefined;
    const done = new Promise<void>((r) => (resolveDone = r));

    const runScan = async (files: readonly string[], urls: readonly string[]) => {
      const started = Date.now();
      const firstScan = urls.filter((u) => !state.has(u));
      const baseline = state.baselineFor(urls.filter((u) => state.has(u)));
      const result = await scanUrls(scanner, urls, { log });
      state.record(result, urls);
      emit({
        type: 'scanned',
        files: [...files],
        urls: [...urls],
        firstScan,
        result,
        diff: diffScans(baseline, result),
        state: state.snapshot() as ScanResult,
        durationMs: Date.now() - started,
      });
    };

    const plan = (files: readonly string[]) => {
      const targets = files.length
        ? targetsForChanges({
            changedFiles: files,
            routes: options.routes ?? {},
            nextjs,
            baseUrl,
            defaultTargets: fallbackRoutes,
          })
        : allTargets({ routes: options.routes ?? {}, defaultTargets: fallbackRoutes, baseUrl });
      const urls = [...new Set(targets.routes.flatMap((t) => (t.url ? [t.url] : [])))];
      return { urls, notes: targets.notes, unmapped: targets.unmapped };
    };

    const runPlanned = async (files: string[]) => {
      const { urls, notes, unmapped } = plan(files);
      if (!urls.length) {
        emit({ type: 'skipped', files, notes, unmapped });
        return;
      }
      emit({ type: 'scanning', files, urls, notes, unmapped });
      try {
        await runScan(files, urls);
      } catch (err) {
        if (!stopped) emit({ type: 'error', message: (err as Error).message ?? String(err) });
      }
    };
    /** Runs `fn` after every earlier run (one scan at a time). */
    const chain = (fn: () => Promise<void>): Promise<void> => {
      queued++;
      const job = queue.then(async () => {
        queued--;
        if (!stopped) await fn();
      });
      queue = job.catch(() => undefined);
      return job;
    };
    // Batches that arrive while a scan runs collect here and become the next run.
    let pending = new Set<string>();
    let drainQueued = false;
    const onBatch = (files: readonly string[]): Promise<void> => {
      for (const f of files) pending.add(f);
      if (drainQueued) return queue;
      drainQueued = true;
      return chain(async () => {
        drainQueued = false;
        const next = [...pending].sort();
        pending = new Set();
        if (next.length) await runPlanned(next);
      });
    };
    const changes = createChangeBatcher(
      options.debounceMs ?? DEFAULT_DEBOUNCE_MS,
      (files) => void onBatch(files),
      options.timers,
    );

    const watcher = options.watcher ?? nodeFileWatcher;
    const unwatch = watchDirs.map((dir) =>
      watcher(
        dir === '.' ? root : join(root, dir),
        (rel) => {
          const file = dir === '.' ? rel : `${dir}/${rel}`;
          if (isWatchedPath(file, ignore)) changes.add(file);
        },
        (err) => emit({ type: 'error', message: `file watcher: ${err.message}` }),
      ),
    );

    const stop = async () => {
      if (stopped) return done;
      stopped = true;
      changes.close();
      for (const u of unwatch) u();
      // Closing the browser first ends a scan in progress quickly (its pages fail to load).
      await scanner.close().catch(() => undefined);
      await queue;
      await server?.stop();
      resolveDone();
      return done;
    };
    options.signal?.addEventListener('abort', () => void stop(), { once: true });

    const { urls: initial } = plan([]);
    emit({
      type: 'ready',
      baseUrl,
      booted: Boolean(server),
      watching: watchDirs,
      routes: initial,
      notes: readyNotes,
    });
    // First run: every known route, so later changes have a baseline to diff against.
    void chain(() => runPlanned([]));

    return {
      baseUrl,
      done,
      trigger: (files = []) => (files.length ? onBatch(files) : chain(() => runPlanned([]))),
      idle: async () => {
        while (queued > 0) await queue;
        await queue;
      },
      stop,
    } satisfies WatchHandle;
  }
}
