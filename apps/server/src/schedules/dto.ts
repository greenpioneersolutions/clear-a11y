import {
  HttpUrlSchema,
  ScanJobPayloadSchema,
  CronError,
  parseCron,
  shortestInterval,
} from '@clear-a11y/queue';
import { z } from 'zod';

const NameSchema = z.string().trim().min(1).max(120);
const CronSchema = z.string().trim().min(1).max(120);

/** POST /schedules. Targets and config follow the same policy as POST /scans (checked separately). */
export const ScheduleCreateSchema = z.strictObject({
  name: NameSchema.optional(),
  targets: ScanJobPayloadSchema.shape.targets,
  cron: CronSchema,
  config: ScanJobPayloadSchema.shape.config,
  enabled: z.boolean().optional(),
  webhookUrl: HttpUrlSchema.optional(),
});
export type ScheduleCreate = z.infer<typeof ScheduleCreateSchema>;

/** PATCH /schedules/:id. `null` removes `name`, `config` or `webhookUrl`. */
export const ScheduleUpdateSchema = z
  .strictObject({
    name: NameSchema.nullable().optional(),
    targets: ScanJobPayloadSchema.shape.targets.optional(),
    cron: CronSchema.optional(),
    config: ScanJobPayloadSchema.shape.config.unwrap().nullable().optional(),
    enabled: z.boolean().optional(),
    webhookUrl: HttpUrlSchema.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'send at least one field to change');
export type ScheduleUpdate = z.infer<typeof ScheduleUpdateSchema>;

export const RunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(20),
});

/**
 * Checks a cron expression and that it runs no more often than every `minMinutes`. Returns a
 * readable problem, or undefined when it is fine.
 */
export function cronProblem(
  expression: string,
  minMinutes: number,
  now = new Date(),
): string | undefined {
  try {
    const cron = parseCron(expression);
    const gap = shortestInterval(cron, now);
    if (gap < minMinutes * 60_000)
      return `runs every ${Math.round(gap / 60_000)} minute(s); this server allows at most one run every ${minMinutes} minute(s)`;
    return undefined;
  } catch (err) {
    return err instanceof CronError ? err.message : 'is not a valid cron expression';
  }
}

/** Schedule ids are UUIDs; anything else is a 404. */
export const isScheduleId = (id: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
