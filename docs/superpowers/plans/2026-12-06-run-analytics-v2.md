# Run Analytics v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Issue:** #29 · **Branch:** `feat/29-run-analytics-v2` · **Worktree:** `/Users/jasonhumphrey/Documents/GitHub/clear-a11y-analytics-v2`

**Goal:** Turn opt-in run analytics (ADR 0004) into the numbers ENTERPRISE.md promises: findings fixed before the audit, time to fix, open findings trending by tier, proof of scans from every entry point, retest and review outcomes, retention, export and a dashboard.

**Architecture:** A v2 run event (core) adds `source`, `coverage` (scope flag plus opt-in salted page hashes) and optional `retest`, `review` and `fix` blocks. The server stores v1 and v2 events (v1 is upgraded on receipt) and computes the finding lifecycle and weekly trend **at read time** with a pure function in core, so deleting or pruning runs can never leave stale derived state. Every entry point sends through the existing `reportRun` in runner. The dashboard is a static HTML file the CLI renders from the server's JSON (reporter package), so no token ever sits in a browser.

**Tech Stack:** TypeScript strict ESM, zod 4, Node `node:sqlite`, NestJS, Vitest (globals), commander (CLI), Electron (desktop), Playwright reporter API.

## Global Constraints

- Nothing is sent unless `analytics.endpoint` is set; `DO_NOT_TRACK=1|true` always wins. No vendor endpoint, ever.
- Events never contain URLs, selectors, page text, names, messages, evidence, source paths or user names. Page hashes are HMAC-SHA256 with a salt the server never sees.
- `core` stays dependency-free (zod only). Engines untouched. Apps stay thin: logic in `core`, `runner`, `reporter`; apps call it.
- A failed send never throws and never changes an exit code.
- Every new function, endpoint and migration gets Vitest tests next to the code, copying the patterns in the neighbouring `*.test.ts`. **Write tests; do not run test suites** (CI runs them). The orchestrator runs lint + typecheck once before the first push.
- Commits: conventional, scope = project name without `@clear-a11y/`, DCO sign-off (`git commit -s`), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No Finding schema change. No detection change, so no benchmark delta is needed.
- Server body limit stays 100 000 bytes by default; the event builder keeps events under `RUN_EVENT_MAX_BYTES = 95_000` by dropping page hashes first.

## Decisions recorded for the PR

1. Lifecycle is computed at read time from stored runs (no materialized table), so retention and deletion stay consistent.
2. A finding is "fixed" only when a later run in the same repo stream, from a lifecycle source, (a) has `scope: full` and is not truncated, or (b) lists the finding's page hash in `coverage.pages`, or (c) is a retest whose `retest.fixed` lists the id. A fixed finding that shows up again is "reopened".
3. Lifecycle sources: `cli, action, playwright, retest, watch, schedule`. `fix` and `desktop` events are recorded and counted but never move the lifecycle (they describe a past scan).
4. Default scope: CLI repo scan without `--changed`/`--since`-style narrowing = `full`; every URL scan, Action run, Playwright run, retest, watch session = `partial`; scheduled scans = `full` (their stream is `schedules/<scheduleId>`). `analytics.scope` overrides for CLI and Action.
5. Pages with a load error, or with any engine error, are left out of coverage; any engine error downgrades `full` to `partial`.
6. Dashboard = `clear-a11y analytics` writes `analytics.html` + `analytics.json` from the server (reporter renders). Not a server page, so no token in browser JS and the file is dogfood-scannable.
7. Export = `GET /runs/export?format=csv|json&kind=runs|findings`, CSV cells starting with `= + - @ \t \r` are prefixed with `'` (formula-injection guard).
8. Retention = `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` (0 = keep forever, default), pruned at start-up and every 24 h; `DELETE /runs/:runId` and `DELETE /runs?repo=&before=` (at least one filter required).
9. Version bumps and changelog come from `nx release` + conventional commits; no manual bumps.
10. Time to fix is measured from the finding's most recent opening (first seen, or its latest reopen) to the fix, so time spent fixed never counts.
11. Page keys keep the Storybook story `id` query parameter (story iframe URLs differ only by `?id=`), so each story has its own page hash; every other query string and fragment is still dropped.
12. Any page with a load error (`page.error`) or any engine error downgrades `full` to `partial`. If an event is still over `RUN_EVENT_MAX_BYTES` after hashes are dropped, the builder trims the findings list and sets `truncated: true` (counts stay exact).
13. Lifecycle streams are keyed by repo and target type (`url` or `repo`). A full repo scan never fixes a finding from URL scans (CLI URL scans, Action URL runs, Playwright, watch, schedules), and the reverse. `LifecycleRun` and `FindingLifecycle` carry `target`; the findings export has a `target` column. `watch` scans a local dev server, so it sends `target: 'url'`.
14. Narrowed runs are always `partial`. `ReportRunOptions` / `RunEventContext` take `narrowed: 'pages' | 'engines'`. `engines` (CLI, retest and watch `--engines`; the Playwright reporter, whose fixture runs only in-place engines) also sends no page hashes and no finding page indexes. `pages` (`--max-stories`, `--previous`, the story cap, a crawl at its page limit, a retest, a watch session, an Action `changed-only` run or one cut short by `max-pages`, a scheduled crawl that reached `crawl.maxPages`) keeps page hashes, because every engine ran on the pages it covered.
15. `analytics.scope` in the config can only downgrade a narrowed run: when `narrowed` is set, a config `full` is ignored. Config `full` still applies to CLI and Action runs with no narrowing. `scan --previous` is sent with `source: 'retest'`.
16. AI-judge findings (rule ids starting `ai/`) count as fixed by absence (full scope or page coverage) only in a run that had an AI provider on. Event v2 `coverage` gains optional `ai: boolean` (callers pass `config.ai.provider !== 'none'`), stored in the server's `ai` column (part of the unreleased v2 schema and the v1 to v2 migration, no schema 3) and read into `LifecycleRun.ai`. A retest's `retest.fixed` still fixes them.
17. Opt-in check families replace the `ai` boolean (decision 16). Core exports `OPT_IN_FAMILIES = ['ai', 'pdf', 'persona']`, `OptInFamily` and `optInFamilyOf(ruleId)`; event v2 `coverage.optIn` is an optional deduped array of families (at most one of each). A finding of an opt-in family (`ai/`, `pdf/`, `persona/`) is fixed by absence only in a run whose `optIn` lists the family; `retest.fixed` is unaffected. `LifecycleRun.optIn` replaces `ai`. The runner's `optInFromConfig(config)` sets `ai` when a provider is on and `ai.judges` is empty (a judge subset leaves the other judges unchecked), `pdf` when `engines.pdf` is on, and `persona` when `personas.tasks` lists tasks that can all run (an AI-planner task needs a provider). CLI scan, retest and watch, the Action and schedules pass it; fix, desktop and Playwright events don't (no findings, or always engine-narrowed). The server's unreleased `ai INTEGER` column becomes `opt_in TEXT` (JSON array or NULL) in the v2 CREATE and the v1 to v2 migration, still no schema 3. A config that switches off an engine that runs by default (or `at.virtualScreenReader`) narrows the run to `engines` (`enginesNarrowedByConfig`), in every caller.
18. Repo scans that cover less than they claim are `pages`-narrowed: a lint-only repo scan (no stories scanned and no `--boot` pages), a runtime layer whose `repo.runtimeTimeoutMs` ran out (`RepoRuntimeSummary.budgetExhausted`), and a `--boot` crawl that reached `crawl.maxPages` (`RepoRuntimeSummary.bootCrawlCapped`). The CLI's `cliScanScope` and the Action's `actionNarrowing` read them; an Action `changed-only: false` run without `storybook-static` is lint only, so it stays `partial`.
19. A repo runtime layer that throws partway through (`RepoRuntimeSummary.runtimeFailed`) is `pages`-narrowed too. In a mixed Action run each event uses only its own side's narrowing, so a lint-only repo side never makes the URL event partial. The opt-in families come from the config, not from what ran (veraPDF missing, failed AI calls, caps): a known limitation, follow-up #34. The `dogfood.yml` step for the dashboard scan is also in #34 (the push credential lacked `workflow` scope); the test still runs in ci.yml's affected integration job.

---

## Parallelism map

```
T1 core schema+config ─► T2 core lifecycle ─► T3 runner builder/sender
                                                   │
                ┌──────────────────────────────────┼─────────────────────────────┐
   Track A (sequential, apps/server)        Track B (parallel, disjoint files)
   A1 store v2                              B1 cli (scan/retest/watch/fix)  apps/cli/src/program.ts
   A2 lifecycle+filters endpoints           B2 action                       apps/action/src/main.ts
   A3 retention+deletion                    B3 playwright reporter          packages/playwright/src/reporter.ts
   A4 export                                B4 desktop review events        apps/desktop/src/main/*
   A5 scheduled scans → events
                └──────────────────────────────────┬─────────────────────────────┘
                                         C1 reporter dashboard + `clear-a11y analytics` (after B1 + A2)
                                         C2 docs (last)
```

T1–T3 strictly sequential (T1/T2 are the only tasks touching `packages/core`). Track A and Track B run in parallel; inside Track A tasks are sequential (shared `run-store.ts`, `runs.controller.ts`, `config.ts`). B1–B4 are independent of each other. C1 needs B1 (same `program.ts`) and A2 (API shape). C2 last.

**Parallel agents** each work in their own worktree branched from the current tip of `feat/29-run-analytics-v2` (`git worktree add ../ca11y-<task> -b wip/29-<task> feat/29-run-analytics-v2`), commit there, and the orchestrator cherry-picks onto the feature branch in order.

---

### Task T1: Event schema v2 and config (core) + ADR 0026

**Files:**

- Modify: `packages/core/src/analytics.ts`
- Modify: `packages/core/src/analytics.test.ts`
- Create: `docs/adr/0026-run-analytics-v2.md`; Modify: `docs/adr/README.md` (index row)

**Interfaces — Produces:**

```ts
export const RUN_EVENT_SCHEMA_VERSION = 2 as const;
export const RUN_EVENT_MAX_FINDINGS = 1000;            // unchanged
export const RUN_EVENT_MAX_PAGES = 1000;
export const RUN_EVENT_MAX_FIXED_IDS = 1000;
export const RUN_EVENT_MAX_BYTES = 95_000;
export const RUN_EVENT_SOURCES = ['cli','action','playwright','retest','fix','watch','schedule','desktop'] as const;
export type RunEventSource = (typeof RUN_EVENT_SOURCES)[number];
export const RunEventSourceSchema: z.ZodEnum<...>;
export const LIFECYCLE_SOURCES: readonly RunEventSource[]; // cli, action, playwright, retest, watch, schedule
export const COVERAGE_SCOPES = ['full','partial'] as const;
export type CoverageScope = (typeof COVERAGE_SCOPES)[number];
export const PAGE_HASH_PATTERN = /^[0-9a-f]{32}$/;
export const RunEventV1Schema;   // the old strict schema, schemaVersion literal(1)
export const RunEventV2Schema;   // see below
export const RunEventSchema;     // z.discriminatedUnion('schemaVersion', [V1, V2]) — what the server accepts
export type RunEventV1 = z.infer<typeof RunEventV1Schema>;
export type RunEvent = z.infer<typeof RunEventV2Schema>;   // what builders produce
export type AnyRunEvent = RunEventV1 | RunEvent;
export function normalizeRunEvent(e: AnyRunEvent): RunEvent;
// AnalyticsConfig gains: scope?: CoverageScope; pageHashes?: boolean; pageHashSaltEnv?: string
```

- [ ] **Step 1: Write the failing tests** (append to `analytics.test.ts`; keep the existing v1 `event()` helper, rename it `v1Event()`, add `v2Event()`):

```ts
import {
  normalizeRunEvent,
  RunEventSchema,
  RunEventV2Schema,
  RUN_EVENT_MAX_PAGES,
  type RunEvent,
  type RunEventV1,
} from './analytics.js';

const v2Event = (): RunEvent => ({
  ...v1Event(),
  schemaVersion: 2,
  source: 'action',
  coverage: { scope: 'partial', pages: ['0123456789abcdef0123456789abcdef'] },
  findings: [{ id: '1a2b3c4d5e6f70', ruleId: 'static/image-alt', tier: 'violation', page: 0 }],
});

describe('run event v2', () => {
  it('accepts v1 and v2 events', () => {
    expect(RunEventSchema.safeParse(v1Event()).success).toBe(true);
    expect(RunEventSchema.safeParse(v2Event()).success).toBe(true);
  });
  it('accepts retest, review and fix blocks', () => {
    const e = {
      ...v2Event(),
      retest: {
        counts: {
          resolved: 1,
          'resolved-differently': 0,
          'still-open': 2,
          changed: 0,
          'element-removed': 0,
          'not-verifiable': 0,
        },
        fixed: ['1a2b3c4d5e6f70'],
      },
      review: { confirmed: 3, rejected: 1, skipped: 0, manual: 2 },
      fix: { drafted: 2, kept: 1, dropped: 1, skipped: 0, error: 0 },
    };
    expect(RunEventV2Schema.safeParse(e).success).toBe(true);
  });
  it('refuses unknown fields, unknown sources and non-hex page hashes', () => {
    expect(RunEventSchema.safeParse({ ...v2Event(), url: 'https://x' }).success).toBe(false);
    expect(RunEventSchema.safeParse({ ...v2Event(), source: 'browser-extension' }).success).toBe(
      false,
    );
    expect(
      RunEventSchema.safeParse({
        ...v2Event(),
        coverage: { scope: 'partial', pages: ['/checkout'] },
      }).success,
    ).toBe(false);
  });
  it('refuses a finding page index outside coverage.pages, or with no pages at all', () => {
    const bad = v2Event();
    bad.findings[0]!.page = 1;
    expect(RunEventSchema.safeParse(bad).success).toBe(false);
    expect(RunEventSchema.safeParse({ ...v2Event(), coverage: { scope: 'full' } }).success).toBe(
      false,
    );
  });
  it('caps coverage pages', () => {
    const pages = Array.from({ length: RUN_EVENT_MAX_PAGES + 1 }, (_, i) =>
      i.toString(16).padStart(32, '0'),
    );
    expect(
      RunEventSchema.safeParse({
        ...v2Event(),
        coverage: { scope: 'partial', pages },
        findings: [],
      }).success,
    ).toBe(false);
  });
  it('upgrades a v1 event to a partial cli event and leaves v2 alone', () => {
    const up = normalizeRunEvent(v1Event());
    expect(up).toMatchObject({ schemaVersion: 2, source: 'cli', coverage: { scope: 'partial' } });
    expect(RunEventV2Schema.safeParse(up).success).toBe(true);
    const e = v2Event();
    expect(normalizeRunEvent(e)).toBe(e);
  });
});

describe('analytics config v2', () => {
  it('stays off and unchanged by default', () => {
    expect(resolveConfig().analytics).toEqual({ endpoint: '' });
  });
  it('accepts scope, pageHashes and a salt variable name', () => {
    const c = resolveConfig({
      analytics: { scope: 'full', pageHashes: true, pageHashSaltEnv: 'A11Y_SALT' },
    });
    expect(c.analytics).toMatchObject({
      scope: 'full',
      pageHashes: true,
      pageHashSaltEnv: 'A11Y_SALT',
    });
  });
  it('refuses pageHashes without a salt variable, and a salt value instead of a name', () => {
    expect(() => resolveConfig({ analytics: { pageHashes: true } })).toThrow(/pageHashSaltEnv/);
    expect(() =>
      resolveConfig({ analytics: { pageHashes: true, pageHashSaltEnv: 'not a name!' } }),
    ).toThrow();
  });
});
```

- [ ] **Step 2: Implement** in `analytics.ts`. Keep the existing patterns; rename the existing strict object `RunEventV1Schema` with `schemaVersion: z.literal(1)`. Add:

```ts
export const RUN_EVENT_SOURCES = [
  'cli',
  'action',
  'playwright',
  'retest',
  'fix',
  'watch',
  'schedule',
  'desktop',
] as const;
export const RunEventSourceSchema = z.enum(RUN_EVENT_SOURCES);
export type RunEventSource = z.infer<typeof RunEventSourceSchema>;
/** Sources whose findings move the finding lifecycle. `fix` and `desktop` describe an earlier scan. */
export const LIFECYCLE_SOURCES: readonly RunEventSource[] = [
  'cli',
  'action',
  'playwright',
  'retest',
  'watch',
  'schedule',
];
export const COVERAGE_SCOPES = ['full', 'partial'] as const;
export const CoverageScopeSchema = z.enum(COVERAGE_SCOPES);
export type CoverageScope = z.infer<typeof CoverageScopeSchema>;
export const PAGE_HASH_PATTERN = /^[0-9a-f]{32}$/;
const FINDING_ID = /^[A-Za-z0-9_-]{1,64}$/;

const RunEventFindingV2Schema = RunEventFindingSchema.extend({
  /** Index into `coverage.pages`: the page (url+state+viewport) the finding was on. */
  page: z.number().int().nonnegative().optional(),
});

export const RunEventV2Schema = z
  .strictObject({
    schemaVersion: z.literal(2),
    runId: z.uuid(),
    timestamp: z.iso.datetime({ offset: true }),
    tool: ToolSchema, // extract the existing tool object into a const
    repo: RepoSchema.optional(), // extract the existing repo object into a const
    source: RunEventSourceSchema,
    target: TargetSchema, // extract
    coverage: z.strictObject({
      scope: CoverageScopeSchema,
      /** Opt-in salted page hashes (HMAC-SHA256, 32 hex) of every page+state+viewport scanned cleanly. */
      pages: z.array(z.string().regex(PAGE_HASH_PATTERN)).max(RUN_EVENT_MAX_PAGES).optional(),
    }),
    counts: CountsSchema, // extract
    findings: z.array(RunEventFindingV2Schema).max(RUN_EVENT_MAX_FINDINGS),
    truncated: z.boolean().optional(),
    retest: z
      .strictObject({
        counts: z.strictObject(
          Object.fromEntries(RETEST_STATUSES.map((s) => [s, count])) as Record<
            RetestStatus,
            typeof count
          >,
        ),
        /** Ids of earlier findings this retest proved fixed (resolved or resolved-differently). */
        fixed: z.array(z.string().regex(FINDING_ID)).max(RUN_EVENT_MAX_FIXED_IDS),
      })
      .optional(),
    review: z
      .strictObject({ confirmed: count, rejected: count, skipped: count, manual: count })
      .optional(),
    fix: z
      .strictObject({ drafted: count, kept: count, dropped: count, skipped: count, error: count })
      .optional(),
  })
  .superRefine((e, ctx) => {
    const n = e.coverage.pages?.length ?? 0;
    e.findings.forEach((f, i) => {
      if (f.page !== undefined && f.page >= n)
        ctx.addIssue({
          code: 'custom',
          path: ['findings', i, 'page'],
          message: 'page index is outside coverage.pages',
        });
    });
  });
```

Import `RETEST_STATUSES`, `type RetestStatus` from `./retest.js` (check for an import cycle: `retest.ts` must not import `analytics.ts`). Note `discriminatedUnion` needs plain object members: build the union from the **unrefined** strict objects and apply the page-index refinement to the union (`RunEventSchema = z.discriminatedUnion('schemaVersion', [V1, V2Base]).superRefine(...)`), and export `RunEventV2Schema = V2Base.superRefine(sameCheck)`. `normalizeRunEvent`:

```ts
export function normalizeRunEvent(e: AnyRunEvent): RunEvent {
  if (e.schemaVersion === 2) return e;
  const { schemaVersion: _v, ...rest } = e;
  return { ...rest, schemaVersion: 2, source: 'cli', coverage: { scope: 'partial' } };
}
```

Config: add to `AnalyticsConfigSchema` object (all optional, no defaults, so the default config is still `{ endpoint: '' }`):

```ts
scope: CoverageScopeSchema.optional().describe('Overrides how much of the site or repo a run counts as covering. `full`: findings missing from this run count as fixed. `partial`: only findings on pages this run scanned (with `pageHashes`) or a retest proved fixed count as fixed. Default: `full` for whole-repo CLI scans and scheduled scans, `partial` for everything else.'),
pageHashes: z.boolean().optional().describe('Send a salted hash of each page scanned (never the URL), so partial runs such as PR scans can also show fixes on the pages they covered. Needs `pageHashSaltEnv`. Off by default.'),
pageHashSaltEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'must be an environment variable name').optional().describe('Name of the environment variable holding the secret salt for `pageHashes`. Use the same salt across your organization; the server never needs it.'),
```

then `.superRefine((a, ctx) => { if (a.pageHashes && !a.pageHashSaltEnv) ctx.addIssue({ code: 'custom', path: ['pageHashSaltEnv'], message: 'pageHashes needs pageHashSaltEnv (the name of the variable holding your salt)' }); })` before `.prefault({})`.

- [ ] **Step 3: ADR 0026** `docs/adr/0026-run-analytics-v2.md` following `docs/adr/template.md`: Context (ENTERPRISE.md metrics not computable from v1), Decision (the schema above, decisions 1–8 from this plan, privacy of page hashes: HMAC with an org salt, no URL leaves, a server operator without the salt cannot reverse them, someone holding the salt can confirm a guessed URL — which is why it is opt-in), Consequences (new public API list: names above, endpoints from A2–A4, `clear-a11y analytics`, server env vars), Alternatives (materialized lifecycle table; treating every absence as fixed; unsalted hashes; server-hosted dashboard page with token in browser). Add the index row to `docs/adr/README.md`.

- [ ] **Step 4: Commit** `feat(core): run event v2 with source, coverage and outcome blocks` (+ ADR in a separate `docs: add ADR 0026 for run analytics v2` commit).

---

### Task T2: Finding lifecycle and weekly trend (core, pure)

**Files:**

- Create: `packages/core/src/analytics-lifecycle.ts`, `packages/core/src/analytics-lifecycle.test.ts`
- Modify: `packages/core/src/index.ts` (add `export * from './analytics-lifecycle.js';`)

**Interfaces — Consumes:** `LIFECYCLE_SOURCES`, `RunEventSource`, `CoverageScope` (T1), `TIERS`, `Tier` (`./finding.js`).
**Produces:**

```ts
export interface LifecycleRun {
  runId: string;
  repo: string | null;
  timestamp: string;
  source: RunEventSource;
  scope: CoverageScope;
  truncated: boolean;
  pages?: readonly string[]; // covered page hashes
  findings: readonly { id: string; ruleId: string; tier: Tier; page?: string }[]; // page = hash
  retestFixed?: readonly string[];
}
export interface LifecycleWindow {
  since?: string;
  until?: string;
}
export interface FindingLifecycle {
  repo: string | null;
  id: string;
  ruleId: string;
  tier: Tier;
  firstSeen: string;
  lastSeen: string;
  status: 'open' | 'fixed';
  fixedAt?: string;
  reopened: number;
  timeToFixMs?: number;
}
export type TierTotals = Record<Tier, number> & { total: number };
export interface LifecycleTrendPoint {
  weekStart: string;
  runs: number;
  open: TierTotals;
  new: number;
  fixed: number;
  reopened: number;
}
export interface LifecycleReport {
  window: LifecycleWindow;
  summary: {
    open: TierTotals; // at the end of the window
    newInWindow: number;
    fixedInWindow: number;
    reopenedInWindow: number;
    timeToFix: {
      count: number;
      medianMs: number | null;
      byTier: Record<Tier, { count: number; medianMs: number | null }>;
    };
  };
  trend: LifecycleTrendPoint[]; // UTC weeks starting Monday, at most 104, oldest first
  findings: FindingLifecycle[]; // sorted: open first, then repo, tier rank, ruleId, id
}
export const LIFECYCLE_MAX_TREND_WEEKS = 104;
export function weekStartUtc(ms: number): number;
export function median(values: readonly number[]): number | null;
export function computeLifecycle(
  runs: readonly LifecycleRun[],
  window?: LifecycleWindow,
): LifecycleReport;
```

- [ ] **Step 1: Write the failing tests** (`analytics-lifecycle.test.ts`). Helper:

```ts
const run = (over: Partial<LifecycleRun> & Pick<LifecycleRun, 'timestamp'>): LifecycleRun => ({
  runId: over.timestamp,
  repo: 'acme/web',
  source: 'cli',
  scope: 'full',
  truncated: false,
  findings: [],
  ...over,
});
const f = (id: string, tier: Tier = 'violation', page?: string) => ({
  id,
  ruleId: `r/${id}`,
  tier,
  ...(page ? { page } : {}),
});
```

Cases (one `it` each, with concrete assertions):

1. A finding seen in run 1 and missing from a later **full** run is `fixed` at that run's timestamp, `timeToFixMs` = difference.
2. Missing from a later **partial** run without pages → stays `open`.
3. Missing from a partial run whose `pages` include the finding's page hash → `fixed`; page hash not included → `open`.
4. Missing from a **truncated** full run → stays `open`.
5. A retest run with `retestFixed: [id]` fixes it even though scope is partial.
6. A fixed finding seen again → `open`, `reopened: 1`, `fixedAt` cleared; `reopenedInWindow` counts it.
7. Runs from `fix` and `desktop` sources are ignored entirely.
8. Repos are separate streams: a full run of `acme/a` never fixes a finding of `acme/b`; `repo: null` is its own stream.
9. Window: `since`/`until` — runs after `until` are ignored; `newInWindow`/`fixedInWindow` only count transitions inside the window; `summary.open` is the state at `until`.
10. Tier change while open moves the count between tiers (open totals stay consistent).
11. Trend: three runs over two UTC weeks → two points with `weekStart` Mondays (`2026-11-30T00:00:00.000Z`, `2026-12-07T00:00:00.000Z`), correct `runs`, `new`, `fixed` and end-of-week `open`; weeks with no runs in between are filled with the carried-over `open` and zero counts; trend trimmed to the last 104 weeks.
12. Same timestamp ordering is stable (tie broken by `runId`), and input order does not matter (shuffle input, same output).
13. `median([])` is `null`; odd and even lengths; `weekStartUtc` for a Sunday 23:59 UTC returns the previous Monday.
14. Empty input returns zero totals, empty trend and findings.

- [ ] **Step 2: Implement** `analytics-lifecycle.ts`:

```ts
import { LIFECYCLE_SOURCES, type CoverageScope, type RunEventSource } from './analytics.js';
import { TIERS, type Tier } from './finding.js';

const DAY = 86_400_000;
export const LIFECYCLE_MAX_TREND_WEEKS = 104;

export function weekStartUtc(ms: number): number {
  const d = new Date(ms);
  const back = (d.getUTCDay() + 6) % 7; // days since Monday
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back);
}

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const zero = (): TierTotals => ({ violation: 0, likely: 0, 'needs-review': 0, total: 0 });
const TIER_RANK: Record<Tier, number> = { violation: 0, likely: 1, 'needs-review': 2 };

type Transition = {
  at: number;
  kind: 'new' | 'fixed' | 'reopened' | 'retier';
  from?: Tier;
  to?: Tier;
};

export function computeLifecycle(
  runs: readonly LifecycleRun[],
  window: LifecycleWindow = {},
): LifecycleReport {
  const since = window.since ? Date.parse(window.since) : -Infinity;
  const until = window.until ? Date.parse(window.until) : Infinity;
  const usable = runs
    .filter((r) => LIFECYCLE_SOURCES.includes(r.source) && Date.parse(r.timestamp) <= until)
    .sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.runId.localeCompare(b.runId),
    );
  const streams = new Map<string, Map<string, FindingLifecycle & { page?: string }>>();
  const transitions: Transition[] = [];
  const runTimes: number[] = [];
  for (const r of usable) {
    const at = Date.parse(r.timestamp);
    runTimes.push(at);
    const key = r.repo ?? '\u0000';
    let state = streams.get(key);
    if (!state) streams.set(key, (state = new Map()));
    const seen = new Set<string>();
    for (const x of r.findings) {
      seen.add(x.id);
      const cur = state.get(x.id);
      if (!cur) {
        state.set(x.id, {
          repo: r.repo,
          id: x.id,
          ruleId: x.ruleId,
          tier: x.tier,
          firstSeen: r.timestamp,
          lastSeen: r.timestamp,
          status: 'open',
          reopened: 0,
          ...(x.page ? { page: x.page } : {}),
        });
        transitions.push({ at, kind: 'new', to: x.tier });
        continue;
      }
      if (cur.status === 'fixed') {
        cur.status = 'open';
        cur.reopened++;
        delete cur.fixedAt;
        delete cur.timeToFixMs;
        transitions.push({ at, kind: 'reopened', to: x.tier });
      } else if (cur.tier !== x.tier)
        transitions.push({ at, kind: 'retier', from: cur.tier, to: x.tier });
      cur.tier = x.tier;
      cur.ruleId = x.ruleId;
      cur.lastSeen = r.timestamp;
      if (x.page) cur.page = x.page;
    }
    const pages = r.pages ? new Set(r.pages) : undefined;
    const retestFixed = new Set(r.retestFixed ?? []);
    const fullCover = r.scope === 'full' && !r.truncated;
    for (const cur of state.values()) {
      if (cur.status !== 'open' || seen.has(cur.id)) continue;
      const covered =
        retestFixed.has(cur.id) ||
        (!r.truncated && (fullCover || (cur.page !== undefined && pages?.has(cur.page) === true)));
      if (!covered) continue;
      cur.status = 'fixed';
      cur.fixedAt = r.timestamp;
      cur.timeToFixMs = at - Date.parse(cur.firstSeen);
      transitions.push({ at, kind: 'fixed', from: cur.tier });
    }
  }
  // ...build summary (transitions inside [since, until]), open totals at the end, timeToFix over
  // findings whose fixedAt is inside the window, and the weekly trend by replaying `transitions`
  // and `runTimes` week by week from weekStartUtc(max(since, first run)) to weekStartUtc(min(until, last run)),
  // carrying `open` forward; keep the last LIFECYCLE_MAX_TREND_WEEKS points. Strip `page` from
  // the returned findings (hashes stay server-side). Sort findings as documented.
}
```

Finish the summary/trend part exactly as described in the comment (apply `+1` to `open[to]` for `new`/`reopened`, `-1` to `open[from]` for `fixed`, `-1 from/+1 to` for `retier`, and keep `total` in step). Return `window` echoing the inputs that were given.

- [ ] **Step 3: Commit** `feat(core): compute finding lifecycle and weekly trend from run events`.

---

### Task T3: Event builder v2, page hashes and sender options (runner)

**Files:**

- Modify: `packages/runner/src/analytics/event.ts`, `event.test.ts`
- Create: `packages/runner/src/analytics/page-hash.ts`, `page-hash.test.ts`
- Modify: `packages/runner/src/analytics/send.ts`, `send.test.ts`, `index.ts`

**Interfaces — Consumes:** T1 schema/config. **Produces:**

```ts
// page-hash.ts
export function pageKey(url: string, state: string, viewport: string): string; // `${viewport} ${state} ${origin}${pathname}`; query and fragment dropped; unparseable URL → the raw string without ?/#
export function hashPage(salt: string, key: string): string; // HMAC-SHA256(salt, key) hex, first 32 chars
export function coveredPageKeys(result: Pick<ScanResult, 'pages' | 'errors'>): string[]; // every url×state×viewport of pages without `error`, minus any key with a ScanError, deduped, sorted

// event.ts
export type RunEventInput = Pick<
  ScanResult,
  'tool' | 'finishedAt' | 'pages' | 'errors' | 'findings'
> & { retest?: ScanResult['retest'] };
export interface RunEventContext {
  target: RunEventTargetType;
  source: RunEventSource;
  scope: CoverageScope;
  repo?: string;
  commit?: string;
  runId?: string;
  timestamp?: string;
  /** Salt for page hashes; when absent, no hashes are sent. */
  pageHashSalt?: string;
  review?: { confirmed: number; rejected: number; skipped: number; manual: number };
  fix?: { drafted: number; kept: number; dropped: number; skipped: number; error: number };
}
export function buildRunEvent(result: RunEventInput, context: RunEventContext): RunEvent;

// send.ts — ReportRunOptions gains:
//   source: RunEventSource; scope?: CoverageScope (default 'partial'; config analytics.scope wins);
//   result: RunEventInput (was ScanResult); review?/fix? passed through to the builder.
// reportRun reads the salt from env[analytics.pageHashSaltEnv] when analytics.pageHashes is true;
// an empty salt → one warning line, event still sent without hashes.
```

- [ ] **Step 1: Write the failing tests.**
      `page-hash.test.ts`: `pageKey` drops query and fragment and keeps origin+path; same input → same hash, different salt → different hash, 32 lowercase hex; `coveredPageKeys` excludes pages with `error`, excludes the url/state/viewport of any ScanError, expands every state, dedupes and sorts.
      `event.test.ts` (extend the existing planted-strings privacy test so it also asserts that no planted string appears when `pageHashSalt` is set — URLs must never leak, only hashes):
- v2 fields: `schemaVersion: 2`, `source` and `scope` copied.
- `scope: 'full'` with any `errors` → `'partial'`.
- With salt: `coverage.pages` = sorted hashes of `coveredPageKeys`, each finding's `page` = index of its page hash; a finding on an errored page has no `page`.
- Without salt: no `coverage.pages`, no `page` on findings.
- More than `RUN_EVENT_MAX_PAGES` covered keys → no pages and no page indices.
- When `JSON.stringify(event).length > RUN_EVENT_MAX_BYTES` with hashes, the builder drops hashes (build a result with 1000 findings with long rule ids to exceed the budget).
- `retest` present on the result → `retest.counts` from `result.retest.counts` (missing statuses filled with 0) and `retest.fixed` = ids of items whose status is in `FIXED_STATUSES` (hashed with `stableHash` if not `SAFE_ID`), capped at `RUN_EVENT_MAX_FIXED_IDS`.
- `review` / `fix` copied when given.
  `send.test.ts`: `reportRun` passes `source`, defaults `scope` to `partial`, honours `analytics.scope` over the caller's scope, sends page hashes when `pageHashes` + salt env set, warns once and sends without hashes when the salt env is empty, and still never throws.

- [ ] **Step 2: Implement.** `hashPage` uses `createHmac('sha256', salt).update(key).digest('hex').slice(0, 32)` from `node:crypto`. In `buildRunEvent`: compute `scope = context.scope === 'full' && result.errors.length === 0 ? 'full' : 'partial'`; build hashes only when `context.pageHashSalt` is non-empty; map `pageKey(f.page.url, f.page.state, f.page.viewport)` → index; assemble, then if `JSON.stringify(candidate).length > RUN_EVENT_MAX_BYTES` rebuild without hashes; parse with `RunEventV2Schema`. Read the existing builder above for the copy-only rules and keep them.

- [ ] **Step 3: Update existing callers' types only as needed to compile** (`apps/cli/src/program.ts` two `reportRun` calls get `source: 'cli'` / `source: 'retest'` — minimal; B1 does the real CLI work). Export the new names from `analytics/index.ts`.

- [ ] **Step 4: Commit** `feat(runner): build v2 run events with source, coverage and salted page hashes`.

---

### Task A1: Store v2 events (server)

**Files:** Modify `apps/server/src/storage/run-store.ts`, `apps/server/src/runs/runs.controller.ts`, `apps/server/src/runs.test.ts`; Create `apps/server/src/storage/run-store.test.ts` if absent (else extend).

**Produces:**

```ts
// RunStore
add(event: AnyRunEvent, receivedAt?: Date): boolean;           // normalizes first
lifecycleRuns(filter: { repo?: string; until?: string }): LifecycleRun[];
```

- [ ] **Step 1: Tests:** opening a v1 database (create one with the old SCHEMA and `user_version = 1`, insert a row) migrates to v2 and keeps the row (`source='cli'`, `scope='partial'`); storing a v2 event round-trips source, scope, page hashes, finding page index → hash, retest/review/fix blocks; `lifecycleRuns` returns runs oldest first with `findings[].page` as hash strings and `retestFixed` ids; filter by repo and until; v1 events posted to `POST /runs` still return 201; a v2 event with an unknown field returns 400.
- [ ] **Step 2: Implement** `SCHEMA_VERSION = 2`. Migration (run inside a transaction when `user_version === 1`):

```sql
ALTER TABLE runs ADD COLUMN source TEXT NOT NULL DEFAULT 'cli';
ALTER TABLE runs ADD COLUMN scope TEXT NOT NULL DEFAULT 'partial';
ALTER TABLE runs ADD COLUMN page_hashes TEXT;      -- JSON array or NULL
ALTER TABLE runs ADD COLUMN retest TEXT;           -- JSON or NULL
ALTER TABLE runs ADD COLUMN review TEXT;
ALTER TABLE runs ADD COLUMN fix TEXT;
ALTER TABLE run_findings ADD COLUMN page_hash TEXT;
CREATE INDEX IF NOT EXISTS runs_timestamp ON runs (timestamp);
CREATE INDEX IF NOT EXISTS runs_repo_timestamp ON runs (repo, timestamp);
```

New databases get the full v2 `CREATE TABLE`. Store `page_hash` per finding by resolving its index. Controller: validate with `RunEventSchema` (union), pass to `store.add` (which calls `normalizeRunEvent`). `lifecycleRuns`: one query for runs (`WHERE (? IS NULL OR repo = ?) AND (? IS NULL OR timestamp <= ?) ORDER BY timestamp, run_id`), one for their findings, joined in JS.

- [ ] **Step 3: Commit** `feat(server): store v2 run events and migrate the analytics database`.

### Task A2: Lifecycle, filters and trends endpoints (server)

**Files:** Modify `run-store.ts`, `runs.controller.ts`, `runs.test.ts`; Create `apps/server/src/runs/query.ts` + `query.test.ts`.

**Produces:**

```ts
// query.ts
export const RunsQuerySchema = z
  .object({
    repo: z.string().refine(isValidRepoName).optional(),
    since: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
    until: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
    source: RunEventSourceSchema.optional(),
  })
  .refine((q) => !q.since || !q.until || Date.parse(q.since) <= Date.parse(q.until), {
    message: 'since must be before until',
  });
export type RunsQuery = z.infer<typeof RunsQuerySchema>;
export function parseRunsQuery(raw: unknown): RunsQuery; // throws BadRequestException with issues
// RunStore.summary(q?: RunsQuery): RunsSummary   — every query gets the same WHERE (repo, since, until, source); adds `bySource: { source, runs }[]` and `outcomes: { retest: counts|null, review: counts|null, fix: counts|null }` summed over the window
// GET /runs/summary?repo&since&until&source  → RunsSummary
// GET /runs/lifecycle?repo&since&until&findings=open|fixed|all|none (default none) → LifecycleReport (findings filtered as asked, at most 5000)
```

- [ ] **Step 1: Tests:** query parsing (bad repo, bad dates, since > until → 400; date-only accepted); summary filters each dimension; `bySource` and `outcomes` sums; `/runs/lifecycle` returns fixed/new counts and a trend for a seeded set of events (full run after partial run, a retest with fixed ids, a reopen); `findings=none` omits the list; auth still required (401 without token when `CLEAR_A11Y_TOKEN` is set — copy the existing auth test pattern).
- [ ] **Step 2: Implement.** Lifecycle: `computeLifecycle(store.lifecycleRuns({ repo, until }), { since, until })`. Source filter does not apply to lifecycle (it is a cross-source view) — document that in the endpoint comment.
- [ ] **Step 3: Commit** `feat(server): filter run summaries and report the finding lifecycle and weekly trend`.

### Task A3: Retention and deletion (server)

**Files:** Modify `apps/server/src/config.ts`, `config.test.ts`, `run-store.ts`, `runs.controller.ts`, `runs.test.ts`, `apps/server/src/app.module.ts` (prune timer lifecycle).

**Produces:** `ServerConfig.analyticsRetentionDays: number` (`CLEAR_A11Y_ANALYTICS_RETENTION_DAYS`, `int(0, 36500).default(0)`); `RunStore.prune(before: Date): number`; `RunStore.delete(filter: { runId?: string; repo?: string; before?: string }): number`; `DELETE /runs/:runId` → `{ deleted }` (404 when 0); `DELETE /runs?repo=&before=` → `{ deleted }`, 400 when neither is given.

- [ ] **Step 1: Tests:** config parses/defaults/rejects negatives; prune deletes runs older than the cutoff (by `timestamp`) and their findings (FK cascade); 0 days never prunes; delete by id, by repo, by before, by both; 400 with no filter; 404 for unknown id; auth required.
- [ ] **Step 2: Implement.** In the module's existing init/shutdown hooks (where `RunStore` is closed): when `analyticsRetentionDays > 0`, prune once on start and `setInterval(..., 24h).unref()`; clear the interval before closing the store; log the count pruned.
- [ ] **Step 3: Commit** `feat(server): retention and deletion for run analytics`.

### Task A4: Export (server)

**Files:** Create `apps/server/src/runs/export.ts`, `export.test.ts`; Modify `runs.controller.ts`, `runs.test.ts`.

**Produces:** `toCsv(rows: Record<string, string | number | null>[], columns: string[]): string` (RFC 4180 quoting, `\r\n`, formula-injection guard: a cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading `'`); `GET /runs/export?format=csv|json&kind=runs|findings&repo&since&until&source`. `kind=runs` columns: `run_id,timestamp,repo,commit,source,scope,target_type,pages,total,violation,likely,needs_review,truncated`. `kind=findings` = lifecycle findings (`repo,id,rule_id,tier,status,first_seen,last_seen,fixed_at,time_to_fix_ms,reopened`). CSV sets `Content-Type: text/csv; charset=utf-8` and `Content-Disposition: attachment; filename="clear-a11y-runs.csv"`.

- [ ] **Step 1: Tests:** quoting of commas, quotes, newlines; the injection guard for each leading character (and that `-1` numbers are **not** prefixed — numbers are written as numbers); json and csv for both kinds; filters applied; bad `format`/`kind` → 400.
- [ ] **Step 2: Implement; Step 3: Commit** `feat(server): export runs and finding lifecycle as CSV or JSON`.

### Task A5: Scheduled scans feed analytics (server)

**Files:** Modify `apps/server/src/schedules/schedule-runs.service.ts`, `apps/server/test/schedules.integration.test.ts` or a unit test next to the service (follow whichever already tests `onSucceeded`).

- [ ] **Step 1: Tests:** after `onSucceeded`, `RunStore` holds one event with `source: 'schedule'`, `scope: 'full'` (or `partial` when the result has engine errors), `repo.name = 'schedules/<scheduleId>'`; a store failure is logged and does not stop the diff/webhook path.
- [ ] **Step 2: Implement:** inject `RUN_STORE`; after `finishRun`, `this.runs.add(buildRunEvent(result, { target: 'url', source: 'schedule', scope: 'full', repo: scheduleStream(run.scheduleId) }))` in its own try/catch. `scheduleStream(id)` returns `schedules/${id}` when `isValidRepoName`, else `schedules/${stableHash(id)}`. Server scans never use page hashes (no salt on the server).
- [ ] **Step 3: Commit** `feat(server): record scheduled scans in run analytics`.

---

### Task B1: CLI sources (scan, retest, watch, fix)

**Files:** Modify `apps/cli/src/program.ts`; tests in `apps/cli/test/cli.integration.test.ts` only if it already covers analytics there, else add `apps/cli/src/analytics-scope.ts` + `.test.ts` for the pure scope decision.

**Produces:** `cliScanScope(target: { kind: 'url' | 'repo' }, flags: { changed?: unknown; since?: unknown; routes?: unknown }): CoverageScope` — `full` only for a repo target with no narrowing flags (read the `scan` command's options to list the exact narrowing flags; any flag that limits files, stories or routes makes it partial).

- [ ] **Step 1: Tests** for `cliScanScope` (every narrowing flag → partial; url → partial; repo plain → full).
- [ ] **Step 2: Implement:** `scan` → `source: 'cli', scope: cliScanScope(...)`; `retest` → `source: 'retest', scope: 'partial'` (the builder adds the `retest` block from `result.retest`); `watch` → keep the latest `event.state` from `scanned` events and, after `await handle.done`, call `reportRun({ result: latest, source: 'watch', scope: 'partial', ... })` once if any scan happened; `fix` → after `runFix`, `reportRun({ result: report, source: 'fix', scope: 'partial', fix: { drafted: run.counts.drafted, kept: run.counts.kept, dropped: run.counts.dropped, skipped: run.counts.skipped, error: run.counts.error }, ... })` with `report.findings` replaced by `[]` so a fix event never adds findings. Read `analytics` config from the resolved config each command already builds (for `fix`, `resolveConfig(configInput)`).
- [ ] **Step 3: Commit** `feat(cli): send run analytics from retest, watch and fix with their source`.

### Task B2: GitHub Action

**Files:** Modify `apps/action/src/main.ts`, `apps/action/src/action.test.ts`; `apps/action/action.yml` only if a new input is needed (it is not: analytics come from the config file input).

- [ ] **Step 1: Tests:** with a config containing `analytics.endpoint` and a fake fetch injected the way the existing tests inject dependencies, the action sends one event with `source: 'action'`, `scope: 'partial'` (or `analytics.scope`), repo from `GITHUB_REPOSITORY` and commit from `GITHUB_SHA` when valid; no config endpoint → no fetch; a send failure is a `core.warning` and the action result is unchanged.
- [ ] **Step 2: Implement:** after reports are written and before outputs are set, call `reportRun({ result, source: 'action', scope: 'partial', target, analytics: resolved.analytics, gitDir: process.env.GITHUB_WORKSPACE ?? process.cwd(), warn: (l) => core.warning(l.trim()) })`. If `GITHUB_REPOSITORY` is a valid repo name and `analytics.repo` is unset, pass it as the repo override (add an optional `repo?: string` to `ReportRunOptions` in runner **only if T3 did not** — T3 owns runner; if missing, set `analytics: { ...resolved.analytics, repo }` instead, no runner change).
- [ ] **Step 3: Commit** `feat(action): send run analytics from pull request scans`.

### Task B3: Playwright reporter

**Files:** Modify `packages/playwright/src/reporter.ts`, `reporter.test.ts`, `packages/playwright/src/options.ts` (+ test) if the reporter needs the config path option.

- [ ] **Step 1: Tests:** `onEnd` with a merged result and a config with an endpoint calls the injected sender once with `source: 'playwright'`, `scope: 'partial'`; no endpoint → no call; failures only warn.
- [ ] **Step 2: Implement:** after the merged report is written in `onEnd`, `await reportRun({ result: merged, source: 'playwright', scope: 'partial', target: 'url', analytics: config.analytics, gitDir: process.cwd(), warn: (l) => process.stderr.write(l) })`. Load config the same way the reporter/fixture already resolves its options; add a constructor option `fetch` for tests if the class has no injection point yet.
- [ ] **Step 3: Commit** `feat(playwright): send run analytics after a test run`.

### Task B4: Desktop review verdicts

**Files:** Modify `apps/desktop/src/main/settings.ts` (+ test), `apps/desktop/src/main/live-review.ts` (+ test); Create `apps/desktop/src/main/analytics.ts` + `analytics.test.ts`. If the Settings view in the renderer lists config sections, add the three analytics fields there (`apps/desktop/src/renderer/views/*`), with labels.

- **Produces:** `reviewOutcomeCounts(session: ReviewSession): { confirmed; rejected; skipped; manual }`; `sendReviewEvent(session, settings, deps)` → `reportRun({ result: { tool: session.source.tool, finishedAt: session.updatedAt, pages: [], errors: [], findings: [] }, source: 'desktop', scope: 'partial', target: 'url', review: reviewOutcomeCounts(session), analytics: settings.analytics, gitDir: process.cwd() })`.
- [ ] **Step 1: Tests:** counts from verdicts + manual; settings accept and persist the analytics section (reuse `AnalyticsConfigSchema`); the live-review end hook calls `sendReviewEvent` once per run end; no endpoint → nothing sent.
- [ ] **Step 2: Implement** the hook where a review run (`runs[]` entry) is closed.
- [ ] **Step 3: Commit** `feat(desktop): send review verdict counts to run analytics`.

---

### Task C1: Analytics dashboard (reporter + `clear-a11y analytics`)

**Files:** Create `packages/reporter/src/analytics-html.ts` + `.test.ts`, export from `packages/reporter/src/index.ts`; Modify `apps/cli/src/program.ts` (new `analytics` command); Create `apps/cli/test/analytics-dogfood.integration.test.ts` (copy `report-dogfood`'s pattern) and add a step to `.github/workflows/dogfood.yml`.

- **Produces:** `renderAnalyticsHtml(data: { generatedAt: string; server: string; query: RunsQuery-like; summary: unknown-shaped RunsSummary; lifecycle: LifecycleReport }): string`. Use the report's existing CSS conventions; content: headline numbers (open by tier, fixed in window, new in window, median time to fix), weekly trend **as a table** (`<caption>`, `<th scope>`), runs by repo, by source, top recurring rules, retest/review/fix outcomes. All text escaped with the reporter's existing escape helper. `lang`, `<title>`, one `<h1>`, landmarks.
- CLI: `clear-a11y analytics --server <url> [--repo] [--since] [--until] [--token-env NAME (default CLEAR_A11Y_ANALYTICS_TOKEN)] [-o dir (default .clear-a11y/analytics)] [--json]`. Fetches `/runs/summary` and `/runs/lifecycle` with the bearer token (`redirect: 'error'`, 10 s timeout), writes `analytics.json` and `analytics.html`. Non-2xx → message + exit 1.
- [ ] **Step 1: Tests:** HTML escapes planted strings in repo names/rule ids; table semantics present; empty data renders "No runs in this window"; CLI command with a fake fetch writes both files and sends `Authorization`; 401 → exit 1 with a clear message. Dogfood test renders sample data and scans it, expecting zero `violation`s.
- [ ] **Step 2: Implement; Step 3: Commit** `feat(reporter): render an analytics dashboard` and `feat(cli): add clear-a11y analytics`.

### Task C2: Docs

**Files:** `ENTERPRISE.md` (Analytics section + Measuring success: which numbers now come from where), `docs/self-hosting.md` (Run analytics: new endpoints, retention env var, migration note), `apps/docs/content/guides/cli.md` and any generated CLI/config reference (run the docs generators the `docs:build` target uses so drift checks pass), `docs/ROADMAP.md` (mark shipped), `docs/PROGRESS.md` (entry), `apps/server/README.md` (endpoints), `packages/playwright/README.md`, `apps/action` README/docs if they list behaviours.

- [ ] **Step 1:** Write plainly for a web developer new to accessibility; explain scope vs page hashes with one example each; state the privacy trade-off of page hashes.
- [ ] **Step 2: Commit** `docs: document run analytics v2 (lifecycle, trends, sources, retention, export, dashboard)`.

---

## Final checks (orchestrator)

- [ ] Every task above checked off.
- [ ] `pnpm nx sync` (no new project deps expected beyond desktop/server → runner/core already present; run anyway).
- [ ] `pnpm nx affected -t lint typecheck --base=main` once, fix, then push.
- [ ] PR: plan, assumptions, decisions 1–9, risks (migration on existing `analytics.db`, page-hash privacy, body size), deploy steps (server restart migrates the DB; optional new env vars).
