import { BadRequestException } from '@nestjs/common';
import { isValidRepoName, RunEventSourceSchema } from '@clear-a11y/core';
import { z } from 'zod';
import { issuesOf } from '../scans/scans.service.js';

const dateParam = z.iso.datetime({ offset: true }).or(z.iso.date());

const sinceBeforeUntil = (q: { since?: string | undefined; until?: string | undefined }) =>
  !q.since ||
  !q.until ||
  Date.parse(boundOf(q.since, 'since')) <= Date.parse(boundOf(q.until, 'until'));

/** Filters shared by `GET /runs/summary` and `GET /runs/lifecycle`. */
export const RunsQuerySchema = z
  .object({
    repo: z.string().refine(isValidRepoName, { message: 'Not a valid repo name.' }).optional(),
    since: dateParam.optional(),
    until: dateParam.optional(),
    source: RunEventSourceSchema.optional(),
  })
  .refine(sinceBeforeUntil, { message: 'since must be before until', path: ['since'] });
export type RunsQuery = z.infer<typeof RunsQuerySchema>;

export const LIFECYCLE_FINDINGS_MODES = ['open', 'fixed', 'all', 'none'] as const;
export type LifecycleFindingsMode = (typeof LIFECYCLE_FINDINGS_MODES)[number];

export const LifecycleQuerySchema = z
  .object({
    repo: z.string().refine(isValidRepoName, { message: 'Not a valid repo name.' }).optional(),
    since: dateParam.optional(),
    until: dateParam.optional(),
    findings: z.enum(LIFECYCLE_FINDINGS_MODES).default('none'),
  })
  .refine(sinceBeforeUntil, { message: 'since must be before until', path: ['since'] });
export type LifecycleQuery = z.infer<typeof LifecycleQuerySchema>;

/** ISO datetime for a bound: a date-only `until` means the end of that UTC day. */
function boundOf(value: string, which: 'since' | 'until'): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return which === 'since' ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
  }
  return new Date(value).toISOString();
}

function normalize<T extends { since?: string | undefined; until?: string | undefined }>(q: T): T {
  const out = { ...q };
  if (q.since) out.since = boundOf(q.since, 'since');
  if (q.until) out.until = boundOf(q.until, 'until');
  return out;
}

function parseWith<S extends z.ZodType<{ since?: string | undefined; until?: string | undefined }>>(
  schema: S,
  raw: unknown,
): z.infer<S> {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new BadRequestException({ message: 'Invalid query.', issues: issuesOf(parsed.error) });
  }
  return normalize(parsed.data);
}

/** Parses and normalizes query parameters; `since`/`until` come back as ISO datetimes. */
export function parseRunsQuery(raw: unknown): RunsQuery {
  return parseWith(RunsQuerySchema, raw);
}

export function parseLifecycleQuery(raw: unknown): LifecycleQuery {
  return parseWith(LifecycleQuerySchema, raw);
}

export const EXPORT_FORMATS = ['csv', 'json'] as const;
export const EXPORT_KINDS = ['runs', 'findings'] as const;

/** `GET /runs/export`: the run filters plus `format` (default json) and `kind` (default runs). */
export const ExportQuerySchema = z
  .object({
    repo: z.string().refine(isValidRepoName, { message: 'Not a valid repo name.' }).optional(),
    since: dateParam.optional(),
    until: dateParam.optional(),
    source: RunEventSourceSchema.optional(),
    format: z.enum(EXPORT_FORMATS).default('json'),
    kind: z.enum(EXPORT_KINDS).default('runs'),
  })
  .refine(sinceBeforeUntil, { message: 'since must be before until', path: ['since'] });
export type ExportQuery = z.infer<typeof ExportQuerySchema>;

export function parseExportQuery(raw: unknown): ExportQuery {
  return parseWith(ExportQuerySchema, raw);
}

/** `DELETE /runs?repo=&before=`: at least one of the two is required. */
export const DeleteRunsQuerySchema = z
  .object({
    repo: z.string().refine(isValidRepoName, { message: 'Not a valid repo name.' }).optional(),
    before: dateParam.optional(),
  })
  .refine((q) => q.repo !== undefined || q.before !== undefined, {
    message: 'Give repo, before or both.',
    path: ['repo'],
  });
export type DeleteRunsQuery = z.infer<typeof DeleteRunsQuerySchema>;

/** Parses the delete filter; a date-only `before` means the start of that UTC day. */
export function parseDeleteRunsQuery(raw: unknown): { repo?: string; before?: string } {
  const parsed = DeleteRunsQuerySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new BadRequestException({ message: 'Invalid query.', issues: issuesOf(parsed.error) });
  }
  const { repo, before } = parsed.data;
  return {
    ...(repo !== undefined ? { repo } : {}),
    ...(before !== undefined
      ? {
          before: /^\d{4}-\d{2}-\d{2}$/.test(before)
            ? `${before}T00:00:00.000Z`
            : new Date(before).toISOString(),
        }
      : {}),
  };
}
