import { z } from 'zod';
import { TierSchema } from './finding.js';
import { RETEST_STATUSES, type RetestStatus } from './retest.js';

/**
 * Run analytics (ADR 0004): one small event per CLI scan, sent only to an endpoint the user
 * configured (`analytics.endpoint`), never by default. The event carries counts and finding ids,
 * never page content: no URLs, selectors, DOM, screenshots, messages or user names.
 *
 * The schema is strict (unknown keys are rejected) so a server storing events can't be made to
 * keep anything beyond these fields.
 */
export const RUN_EVENT_SCHEMA_VERSION = 2 as const;
/** Version 1 events (ADR 0004) are still accepted by servers and upgraded with `normalizeRunEvent`. */
export const RUN_EVENT_V1_SCHEMA_VERSION = 1 as const;

/**
 * Cap on findings listed in one event (about 90 KB of JSON, under the server's default 100 KB body
 * limit). Larger runs send the first ones and set `truncated`; `counts` stay exact.
 */
export const RUN_EVENT_MAX_FINDINGS = 1000;
/** Cap on page hashes in `coverage.pages` (32 hex characters each). */
export const RUN_EVENT_MAX_PAGES = 1000;
/**
 * Cap on `coverage.unchecked` entries (rule and page pairs a rule had too little to judge, ADR 0026
 * Amendment 2). A run with more falls back to `partial` without those page views' hashes.
 */
export const RUN_EVENT_MAX_UNCHECKED = 1000;
/** Cap on ids in `retest.fixed`. */
export const RUN_EVENT_MAX_FIXED_IDS = 1000;
/** Builders keep a serialized event under this size (the server's default body limit is 100 000). */
export const RUN_EVENT_MAX_BYTES = 95_000;

export const RUN_EVENT_SOURCES = [
  'cli',
  'action',
  'playwright',
  'retest',
  'fix',
  'watch',
  'schedule',
  'desktop',
  'extension',
  'mcp',
] as const;
export const RunEventSourceSchema = z.enum(RUN_EVENT_SOURCES);
export type RunEventSource = z.infer<typeof RunEventSourceSchema>;
/**
 * Sources whose findings move the finding lifecycle. `fix` and `desktop` describe an earlier scan;
 * `extension` scans a tab in whatever state the user left it, so a missing finding proves nothing
 * about the page's usual state (ADR 0031).
 */
export const LIFECYCLE_SOURCES: readonly RunEventSource[] = [
  'cli',
  'action',
  'playwright',
  'retest',
  'watch',
  'schedule',
  'mcp',
];

export const COVERAGE_SCOPES = ['full', 'partial'] as const;
export const CoverageScopeSchema = z.enum(COVERAGE_SCOPES);
export type CoverageScope = z.infer<typeof CoverageScopeSchema>;

/**
 * Rule families that only run when the user turns them on: AI judges (`ai/`, an AI provider),
 * PDF checks (`pdf/`, `engines.pdf`), persona agents (`persona/`, `personas.tasks`), OCR checks
 * (`ocr/`, `engines.ocr`) and the flash check (`visual/flash-threshold`, `visual.flash`). A run
 * without a family can't find its findings, so their absence proves nothing. New families are
 * appended, so stored lists keep their order.
 */
export const OPT_IN_FAMILIES = ['ai', 'pdf', 'persona', 'ocr', 'flash'] as const;
export const OptInFamilySchema = z.enum(OPT_IN_FAMILIES);
export type OptInFamily = z.infer<typeof OptInFamilySchema>;

/**
 * Opt-in rules inside an engine that otherwise always runs, by exact rule id: their prefix names
 * that engine, so the prefix can't tell their family. The other rules of the engine stay outside
 * every family.
 */
const OPT_IN_RULES: Readonly<Record<string, OptInFamily>> = {
  // engine-visual's flash check runs only with `visual.flash` (#176).
  'visual/flash-threshold': 'flash',
};

/**
 * The opt-in family of a rule id (`ai/alt-text` -> `ai`, `visual/flash-threshold` -> `flash`), or
 * undefined for rules that always run.
 */
export function optInFamilyOf(ruleId: string): OptInFamily | undefined {
  if (Object.hasOwn(OPT_IN_RULES, ruleId)) return OPT_IN_RULES[ruleId];
  const slash = ruleId.indexOf('/');
  if (slash < 1) return undefined;
  const prefix = ruleId.slice(0, slash);
  return (OPT_IN_FAMILIES as readonly string[]).includes(prefix)
    ? (prefix as OptInFamily)
    : undefined;
}

/**
 * The opt-in family of an engine, from its name: `engine-pdf` (or `pdf`) for PDF checks,
 * `engine-ocr` (or `ocr`) for OCR checks, `ai*` (`ai-judges`, `ai-alt-text`,
 * `ai-native-label-quality`) for AI judges, `persona*` (`persona`, `persona-keyboard-only`) for
 * persona agents. Undefined for every other engine, engine-visual included: its opt-in flash rule
 * has a family by rule id (`optInFamilyOf`), its other rules have none.
 */
export function familyOfEngine(engine: string): OptInFamily | undefined {
  if (engine === 'engine-pdf' || engine === 'pdf') return 'pdf';
  if (engine === 'engine-ocr' || engine === 'ocr') return 'ocr';
  if (engine.startsWith('ai')) return 'ai';
  if (engine.startsWith('persona')) return 'persona';
  return undefined;
}

/** A salted page hash: 32 hex characters (HMAC-SHA256, truncated). Never a URL. */
export const PAGE_HASH_PATTERN = /^[0-9a-f]{32}$/;

/** Rule ids look like `keyboard/focus-order-backward`. */
const RULE_ID = /^[a-z0-9][a-z0-9._/-]{0,119}$/i;
/** A success criterion number like `1.4.3`. */
const SC = /^\d\.\d{1,2}\.\d{1,2}$/;
/** A repo name like `checkout-web` or `acme/checkout-web`: no scheme, host or credentials. */
const REPO_NAME = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+){0,3}$/;

export const RunEventTargetTypeSchema = z
  .enum(['url', 'repo', 'app'])
  .describe(
    'What was scanned: url (live web pages), repo (a source repo and its Storybook) or app (a native app driven through Appium).',
  );
export type RunEventTargetType = z.infer<typeof RunEventTargetTypeSchema>;

const count = z.number().int().nonnegative();
const FINDING_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const RunEventFindingSchema = z.strictObject({
  id: z.string().regex(FINDING_ID),
  ruleId: z.string().regex(RULE_ID),
  tier: TierSchema,
});
export type RunEventFinding = z.infer<typeof RunEventFindingSchema>;

const ToolSchema = z.strictObject({
  name: z.literal('clear-a11y'),
  version: z.string().regex(/^[0-9A-Za-z.+-]{1,40}$/),
});
const RepoSchema = z.strictObject({
  name: z.string().regex(REPO_NAME).max(200).optional(),
  /** Full or abbreviated git commit hash. */
  commit: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/)
    .optional(),
});
const TargetSchema = z.strictObject({
  type: RunEventTargetTypeSchema,
  /** Distinct pages (or stories, or app screens) scanned. */
  pages: count,
});
const CountsSchema = z.strictObject({
  total: count,
  byTier: z.strictObject({ violation: count, likely: count, 'needs-review': count }),
  bySc: z.record(z.string().regex(SC), count),
});

export const RunEventV1Schema = z.strictObject({
  schemaVersion: z.literal(RUN_EVENT_V1_SCHEMA_VERSION),
  /** Random UUID per run. Lets a server ignore a retried event. */
  runId: z.uuid(),
  /** When the scan finished (ISO 8601). */
  timestamp: z.iso.datetime({ offset: true }),
  tool: ToolSchema,
  repo: RepoSchema.optional(),
  target: TargetSchema,
  counts: CountsSchema,
  findings: z.array(RunEventFindingSchema).max(RUN_EVENT_MAX_FINDINGS),
  /** True when the run had more findings than `RUN_EVENT_MAX_FINDINGS`; `counts` stay exact. */
  truncated: z.boolean().optional(),
});

const RunEventFindingV2Schema = RunEventFindingSchema.extend({
  /** Index into `coverage.pages`: the page (url+state+viewport) the finding was on. */
  page: z.number().int().nonnegative().optional(),
});

/**
 * A rule that finished but couldn't judge a page view (an `incompletePages` entry whose reason is
 * not a gap, such as `too-little-text`; ADR 0026 Amendment 2). `page` is an index into
 * `coverage.pages`; without it, the rule couldn't judge some page view of the run.
 */
export const RunEventUncheckedSchema = z.strictObject({
  ruleId: z.string().regex(RULE_ID),
  page: z.number().int().nonnegative().optional(),
});
export type RunEventUnchecked = z.infer<typeof RunEventUncheckedSchema>;

const uncheckedKey = (u: RunEventUnchecked): string => `${u.ruleId} ${u.page ?? ''}`;

const retestCounts = z.strictObject(
  Object.fromEntries(RETEST_STATUSES.map((s) => [s, count])) as Record<RetestStatus, typeof count>,
);

// Kept unrefined: `z.discriminatedUnion` needs plain object members.
const RunEventV2BaseSchema = z.strictObject({
  schemaVersion: z.literal(RUN_EVENT_SCHEMA_VERSION),
  runId: z.uuid(),
  timestamp: z.iso.datetime({ offset: true }),
  tool: ToolSchema,
  repo: RepoSchema.optional(),
  /** Which entry point produced the run. */
  source: RunEventSourceSchema,
  target: TargetSchema,
  coverage: z.strictObject({
    scope: CoverageScopeSchema,
    /** Opt-in salted page hashes (HMAC-SHA256, 32 hex) of every page+state+viewport scanned cleanly. */
    pages: z.array(z.string().regex(PAGE_HASH_PATTERN)).max(RUN_EVENT_MAX_PAGES).optional(),
    /**
     * Opt-in rule families the run had on (`OPT_IN_FAMILIES`), so their findings missing from the
     * run can count as fixed. Each family at most once.
     */
    optIn: z
      .array(OptInFamilySchema)
      .max(OPT_IN_FAMILIES.length)
      .refine((list) => new Set(list).size === list.length, { message: 'duplicate family' })
      .optional(),
    /**
     * Rules that couldn't judge a page view (ADR 0026 Amendment 2): their findings missing from
     * this run don't count as fixed there. Each rule and page at most once. Omitted when empty, so
     * runs without such page views still reach servers that predate the field.
     */
    unchecked: z
      .array(RunEventUncheckedSchema)
      .max(RUN_EVENT_MAX_UNCHECKED)
      .refine((list) => new Set(list.map(uncheckedKey)).size === list.length, {
        message: 'duplicate rule and page',
      })
      .optional(),
  }),
  counts: CountsSchema,
  findings: z.array(RunEventFindingV2Schema).max(RUN_EVENT_MAX_FINDINGS),
  truncated: z.boolean().optional(),
  retest: z
    .strictObject({
      counts: retestCounts,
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
});

/** Every finding's and unchecked entry's page index must point into `coverage.pages`. */
function checkPageIndexes(
  e: RunEventV1 | z.infer<typeof RunEventV2BaseSchema>,
  ctx: z.RefinementCtx,
): void {
  if (e.schemaVersion !== 2) return;
  const n = e.coverage.pages?.length ?? 0;
  e.findings.forEach((f, i) => {
    if (f.page !== undefined && f.page >= n) {
      ctx.addIssue({
        code: 'custom',
        path: ['findings', i, 'page'],
        message: 'page index is outside coverage.pages',
      });
    }
  });
  e.coverage.unchecked?.forEach((u, i) => {
    if (u.page !== undefined && u.page >= n) {
      ctx.addIssue({
        code: 'custom',
        path: ['coverage', 'unchecked', i, 'page'],
        message: 'page index is outside coverage.pages',
      });
    }
  });
}

export const RunEventV2Schema = RunEventV2BaseSchema.superRefine(checkPageIndexes);

/** What a server accepts: a v1 or v2 event. */
export const RunEventSchema = z
  .discriminatedUnion('schemaVersion', [RunEventV1Schema, RunEventV2BaseSchema])
  .superRefine(checkPageIndexes);

export type RunEventV1 = z.infer<typeof RunEventV1Schema>;
/** What builders produce (v2). */
export type RunEvent = z.infer<typeof RunEventV2Schema>;
export type AnyRunEvent = RunEventV1 | RunEvent;

/** Upgrades a v1 event: a v1 event came from the CLI and covered an unknown part of the target. */
export function normalizeRunEvent(e: AnyRunEvent): RunEvent {
  if (e.schemaVersion === 2) return e;
  const { schemaVersion: _version, ...rest } = e;
  return { ...rest, schemaVersion: 2, source: 'cli', coverage: { scope: 'partial' } };
}

export function isValidRepoName(name: string): boolean {
  return name.length <= 200 && REPO_NAME.test(name);
}

/** Config section. Empty endpoint (the default) means analytics are off: no network call at all. */
export const AnalyticsConfigSchema = z
  .object({
    endpoint: z
      .string()
      .default('')
      .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), {
        message: 'must be empty or an http(s) URL',
      })
      .describe(
        'URL of your own server to send one summary event to after every run: CLI scans, retests, watch sessions, `fix` runs, GitHub Action runs, Playwright reporter runs, desktop reviews, Chrome extension Local-mode scans (sent by `clear-a11y connect`) and MCP server tool runs (with `--config`), for example `https://a11y.internal.example.com/runs` (a Clear A11Y server). Empty, the default, means nothing is sent and no network call is made. Setting `DO_NOT_TRACK=1` also turns it off. Events hold counts and finding ids only: never page text, DOM, selectors, screenshots, URLs or user names.',
      ),
    repo: z
      .string()
      .refine(isValidRepoName, {
        message: 'must be a plain name like checkout-web or acme/checkout-web',
      })
      .optional()
      .describe(
        'Repo name to report with each event, for example `acme/checkout-web`. Default: read from the git `origin` remote of the scanned repo (or the current folder), without host or credentials.',
      ),
    tokenEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'must be an environment variable name')
      .optional()
      .describe(
        "Name of the environment variable holding the bearer token for the endpoint (the server's `CLEAR_A11Y_TOKEN`). Tokens are never stored in the config file.",
      ),
    scope: CoverageScopeSchema.optional().describe(
      'Overrides how much of the site or repo a run counts as covering. `full`: findings missing from this run count as fixed. `partial`: only findings on pages this run scanned (with `pageHashes`) or a retest proved fixed count as fixed. Applies to CLI scans, GitHub Action runs and MCP server scans only. Default: `full` for whole-repo CLI and MCP scans and scheduled scans, `partial` for everything else. A run that checked less than its target is always `partial`, whatever this says: `--engines`, an engine switched off in `engines`, an engine option that switches a default check off (`at.virtualScreenReader: false`, a `visual` check such as `visual.contrast` set to `false`, `0` for `visual.maxContrastCandidates`, `visual.maxNonTextCandidates`, `visual.maxHoverTriggers`, `at.probeButtons`, `at.probeForms`, `keyboard.focusVisibleMaxStops`, `states.maxStates`, `states.maxForms`, `states.maxInputs` or `widgets.maxDialogProbes`, or `states.viewports` or `widgets.contracts` leaving a viewport or widget kind out; for app scans `native.fontScales: []`, `native.orientation: false` or `native.audit: false`), `--max-stories` or the story cap, a non-empty `repo.storyFilter`, `--previous`, a `--crawl` that reached `--max-pages`, a repo scan with no runtime layer (lint only: no Storybook stories and no `--boot`), a repo scan whose lint layer hit `repo.maxFiles` or skipped files over `repo.maxFileBytes`, a repo scan whose runtime time budget ran out or whose runtime layer failed partway through, or a `--boot` crawl that reached `crawl.maxPages`. Volume caps such as `widgets.maxPerKind` are not narrowing. Reaching a read cap such as `keyboard.maxStops` still makes the run `partial` and leaves that page out of the page hashes (ADR 0026).',
    ),
    pageHashes: z
      .boolean()
      .optional()
      .describe(
        'Send a salted hash of each page scanned (never the URL), so partial runs such as PR scans can also show fixes on the pages they covered. Needs `pageHashSaltEnv`. Off by default.',
      ),
    pageHashSaltEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'must be an environment variable name')
      .optional()
      .describe(
        'Name of the environment variable holding the secret salt for `pageHashes`. Use the same salt across your organization; the server never needs it.',
      ),
  })
  .superRefine((a, ctx) => {
    if (a.pageHashes && !a.pageHashSaltEnv) {
      ctx.addIssue({
        code: 'custom',
        path: ['pageHashSaltEnv'],
        message: 'pageHashes needs pageHashSaltEnv (the name of the variable holding your salt)',
      });
    }
  })
  .prefault({})
  .describe(
    'Opt-in run analytics sent to a server you run. Off by default. See the Analytics section of ENTERPRISE.md.',
  );
export type AnalyticsConfig = z.infer<typeof AnalyticsConfigSchema>;
