import { ConfigSchema, type ClearA11yConfigInput, type ScanResult } from '@clear-a11y/core';
import { z } from 'zod';

export const MAX_PAYLOAD_TARGETS = 100;
export const MAX_URL_LENGTH = 2048;

/** An absolute http(s) URL. `file:`, `javascript:`, `data:` and the rest are rejected. */
export const HttpUrlSchema = z
  .string()
  .max(MAX_URL_LENGTH)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
    } catch {
      return false;
    }
  }, 'must be an absolute http:// or https:// URL');

/** An Android package name or iOS bundle id, e.g. `com.example.shop`. */
export const APP_ID_PATTERN = /^[A-Za-z][\w-]*(\.[\w-]+)+$/;

export const AppIdSchema = z
  .string()
  .max(255)
  .regex(APP_ID_PATTERN, 'must be an Android package name or iOS bundle id, e.g. com.example.shop');

/** Schemes a deep link may never use: they run code or read local data instead of opening a screen. */
const BLOCKED_DEEP_LINK_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'vbscript:', 'blob:']);

/** A deep link that opens one screen of an app, e.g. `myapp://settings`. */
export const DeepLinkSchema = z
  .string()
  .max(MAX_URL_LENGTH)
  .refine((value) => {
    try {
      return !BLOCKED_DEEP_LINK_SCHEMES.has(new URL(value).protocol);
    } catch {
      return false;
    }
  }, 'must be a deep link such as myapp://settings');

/** Core's config schema, rejecting unknown top-level keys instead of silently dropping them. */
const StrictConfigSchema = ConfigSchema.strict();

/** `config`: the `clear-a11y.config.json` shape, validated by core and stored as given. */
const JobConfigSchema = z
  .record(z.string(), z.unknown())
  .superRefine((value, ctx) => {
    const parsed = StrictConfigSchema.safeParse(value);
    if (parsed.success) return;
    for (const issue of parsed.error.issues) {
      ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
    }
  })
  .optional();

/** Free text shown in job lists. */
const JobLabelSchema = z.string().max(200).optional();

/**
 * A URL scan job: what to scan and how. Plain JSON, so it can sit in SQLite or Redis. Defined here
 * rather than imported from the runner because `queue` (data-access) may only depend on `core`.
 * `config` is the same shape as `clear-a11y.config.json`, validated by core's `ConfigSchema` and
 * stored as given (defaults are applied by the runner). `kind` may be left out: jobs queued
 * before app scans existed have none, and a job without `kind` is a URL scan.
 *
 * This schema is the URL alternative only (schedules build on its `shape`).
 * `AnyScanJobPayloadSchema` accepts both URL and app jobs.
 */
export const ScanJobPayloadSchema = z.strictObject({
  kind: z.literal('url').optional(),
  targets: z.array(HttpUrlSchema).min(1).max(MAX_PAYLOAD_TARGETS),
  config: JobConfigSchema,
  label: JobLabelSchema,
});

/** The URL scan job schema, under a name that says what it accepts. */
export const UrlScanJobPayloadSchema = ScanJobPayloadSchema;

/**
 * A native app scan job (ADR 0027): the app to open and the screens (deep links) to visit. The
 * worker puts these into `config.native`. Without `screens`, the screen shown after launch is
 * scanned.
 */
export const AppScanJobPayloadSchema = z.strictObject({
  kind: z.literal('app'),
  appId: AppIdSchema,
  /** App build to install first (.apk, .app or .ipa). Omit when the app is already installed. */
  app: z.string().min(1).max(4096).optional(),
  platform: z.enum(['android', 'ios']).optional(),
  screens: z.array(DeepLinkSchema).max(MAX_PAYLOAD_TARGETS).optional(),
  config: JobConfigSchema,
  label: JobLabelSchema,
});

/** Any scan job: a URL scan (`kind` absent or `url`) or an app scan (`kind: 'app'`). */
export const AnyScanJobPayloadSchema = z.discriminatedUnion('kind', [
  ScanJobPayloadSchema,
  AppScanJobPayloadSchema,
]);

type WithConfig<T> = Omit<T, 'config'> & { config?: ClearA11yConfigInput };

export type UrlScanJobPayload = WithConfig<z.infer<typeof ScanJobPayloadSchema>>;
export type AppScanJobPayload = WithConfig<z.infer<typeof AppScanJobPayloadSchema>>;
/** What the server queues: a URL scan or an app scan. */
export type ScanJobPayload = UrlScanJobPayload | AppScanJobPayload;

export function isAppScanJobPayload(payload: ScanJobPayload): payload is AppScanJobPayload {
  return payload.kind === 'app';
}

/** What a job scans, as shown in job lists: its URLs, or `app://<appId>` for an app scan. */
export function scanJobTargets(payload: ScanJobPayload): string[] {
  return isAppScanJobPayload(payload) ? [`app://${payload.appId}`] : [...payload.targets];
}

/** Validates a URL or app scan job. Throws a ZodError naming the field that is wrong. */
export function parseScanJobPayload(input: unknown): ScanJobPayload {
  return AnyScanJobPayloadSchema.parse(input) as ScanJobPayload;
}

/** What a scan job stores as its result: a small summary; the full `ScanResult` lives elsewhere. */
export interface ScanJobResult {
  /** Where the full canonical JSON report is stored (implementation-defined, e.g. a file path). */
  resultRef: string;
  summary: ScanResult['summary'];
  pages: number;
  errors: number;
}
