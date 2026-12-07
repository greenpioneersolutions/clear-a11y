import { z } from 'zod';
import { TierSchema } from './finding.js';

/**
 * Run analytics (ADR 0004): one small event per CLI scan, sent only to an endpoint the user
 * configured (`analytics.endpoint`), never by default. The event carries counts and finding ids,
 * never page content: no URLs, selectors, DOM, screenshots, messages or user names.
 *
 * The schema is strict (unknown keys are rejected) so a server storing events can't be made to
 * keep anything beyond these fields.
 */
export const RUN_EVENT_SCHEMA_VERSION = 1 as const;

/**
 * Cap on findings listed in one event (about 90 KB of JSON, under the server's default 100 KB body
 * limit). Larger runs send the first ones and set `truncated`; `counts` stay exact.
 */
export const RUN_EVENT_MAX_FINDINGS = 1000;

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

export const RunEventFindingSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  ruleId: z.string().regex(RULE_ID),
  tier: TierSchema,
});
export type RunEventFinding = z.infer<typeof RunEventFindingSchema>;

export const RunEventSchema = z.strictObject({
  schemaVersion: z.literal(RUN_EVENT_SCHEMA_VERSION),
  /** Random UUID per run. Lets a server ignore a retried event. */
  runId: z.uuid(),
  /** When the scan finished (ISO 8601). */
  timestamp: z.iso.datetime({ offset: true }),
  tool: z.strictObject({
    name: z.literal('clear-a11y'),
    version: z.string().regex(/^[0-9A-Za-z.+-]{1,40}$/),
  }),
  repo: z
    .strictObject({
      name: z.string().regex(REPO_NAME).max(200).optional(),
      /** Full or abbreviated git commit hash. */
      commit: z
        .string()
        .regex(/^[0-9a-f]{7,64}$/)
        .optional(),
    })
    .optional(),
  target: z.strictObject({
    type: RunEventTargetTypeSchema,
    /** Distinct pages (or stories, or app screens) scanned. */
    pages: count,
  }),
  counts: z.strictObject({
    total: count,
    byTier: z.strictObject({ violation: count, likely: count, 'needs-review': count }),
    bySc: z.record(z.string().regex(SC), count),
  }),
  findings: z.array(RunEventFindingSchema).max(RUN_EVENT_MAX_FINDINGS),
  /** True when the run had more findings than `RUN_EVENT_MAX_FINDINGS`; `counts` stay exact. */
  truncated: z.boolean().optional(),
});
export type RunEvent = z.infer<typeof RunEventSchema>;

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
        'URL of your own server to send one summary event to after every CLI scan, for example `https://a11y.internal.example.com/runs` (a Clear A11Y server). Empty, the default, means nothing is sent and no network call is made. Setting `DO_NOT_TRACK=1` also turns it off. Events hold counts and finding ids only: never page text, DOM, selectors, screenshots, URLs or user names.',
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
  })
  .prefault({})
  .describe(
    'Opt-in run analytics sent to a server you run. Off by default. See the Analytics section of ENTERPRISE.md.',
  );
export type AnalyticsConfig = z.infer<typeof AnalyticsConfigSchema>;
