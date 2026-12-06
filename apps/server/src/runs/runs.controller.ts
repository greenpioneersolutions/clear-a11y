import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Headers,
  Inject,
  Post,
  Query,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { computeLifecycle, RunEventSchema } from '@clear-a11y/core';
import { parseDeleteRunsQuery, parseLifecycleQuery, parseRunsQuery } from './query.js';
import { issuesOf } from '../scans/scans.service.js';
import type { RunStore } from '../storage/run-store.js';
import { RUN_STORE } from '../tokens.js';

/** At most this many findings are listed by `GET /runs/lifecycle?findings=...`. */
export const LIFECYCLE_MAX_FINDINGS = 5000;

/** Caps a findings list; `truncated` is true when something was cut. */
export function capFindings<T>(
  all: readonly T[],
  cap = LIFECYCLE_MAX_FINDINGS,
): { findings: T[]; truncated: boolean } {
  return { findings: all.slice(0, cap), truncated: all.length > cap };
}

interface StatusResponse {
  status(code: number): unknown;
}

/**
 * Opt-in run analytics (ADR 0004). `clear-a11y scan` posts one event here when the user sets
 * `analytics.endpoint`; the accessibility team reads the totals from `GET /runs/summary`.
 * Bearer-token auth applies like every other route (global AuthGuard).
 */
@Controller('runs')
export class RunsController {
  constructor(@Inject(RUN_STORE) private readonly store: RunStore) {}

  @Post()
  record(
    @Body() body: unknown,
    @Headers('content-type') contentType: string | undefined,
    @Res({ passthrough: true }) res: StatusResponse,
  ) {
    if (!contentType || !/^application\/json\b/i.test(contentType)) {
      throw new UnsupportedMediaTypeException('Send the run event as application/json.');
    }
    // Strict schema: unknown fields are refused, so nothing beyond counts and ids is stored.
    const parsed = RunEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid run event.',
        issues: issuesOf(parsed.error),
      });
    }
    const stored = this.store.add(parsed.data);
    // 201 for a new run; 200 when this run id was already stored (a retried send).
    res.status(stored ? 201 : 200);
    return { runId: parsed.data.runId, stored };
  }

  /** Totals for the runs matching `repo`, `since`, `until` and `source` (all optional). */
  // Offset `since`/`until` in a query string must URL-encode `+` as `%2B` (a bare `+` is a space).
  @Get('summary')
  summary(@Query() query: Record<string, unknown>) {
    return this.store.summary(parseRunsQuery(query));
  }

  /**
   * Finding lifecycle (open, fixed, reopened, time to fix) and weekly trend, computed from the
   * stored runs. The `source` filter does not apply here: lifecycle is a cross-source view.
   * `findings=open|fixed|all` also lists the findings (at most 5000); default `none` omits them.
   */
  // Offset `since`/`until` in a query string must URL-encode `+` as `%2B` (a bare `+` is a space).
  @Get('lifecycle')
  lifecycle(@Query() query: Record<string, unknown>) {
    const { findings: mode, ...q } = parseLifecycleQuery(query);
    const runs = this.store.lifecycleRuns({
      ...(q.repo ? { repo: q.repo } : {}),
      ...(q.until ? { until: q.until } : {}),
    });
    const report = computeLifecycle(runs, {
      ...(q.since ? { since: q.since } : {}),
      ...(q.until ? { until: q.until } : {}),
    });
    const all =
      mode === 'none' ? [] : report.findings.filter((f) => mode === 'all' || f.status === mode);
    const { findings, truncated } = capFindings(all);
    return {
      ...report,
      findings,
      ...(truncated ? { findingsTruncated: true } : {}),
    };
  }

  /** Deletes runs (and their findings) matching `repo` and/or `before`; one is required. */
  @Delete()
  deleteMany(@Query() query: Record<string, unknown>) {
    return { deleted: this.store.delete(parseDeleteRunsQuery(query)) };
  }

  /** Deletes one run and its findings. */
  @Delete(':runId')
  deleteOne(@Param('runId') runId: string) {
    const deleted = this.store.delete({ runId });
    if (deleted === 0) throw new NotFoundException('No such run.');
    return { deleted };
  }
}
