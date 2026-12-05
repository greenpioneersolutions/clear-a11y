import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Post,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { RunEventSchema } from '@clear-a11y/core';
import { issuesOf } from '../scans/scans.service.js';
import type { RunStore } from '../storage/run-store.js';
import { RUN_STORE } from '../tokens.js';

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

  @Get('summary')
  summary() {
    return this.store.summary();
  }
}
