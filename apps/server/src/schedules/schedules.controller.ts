import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { issuesOf } from '../scans/scans.service.js';
import { ScanRateLimitGuard } from '../security/rate-limit.js';
import { RunsQuerySchema } from './dto.js';
import { SchedulesService } from './schedules.service.js';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

function requireJson(contentType: string | undefined): void {
  if (!contentType || !/^application\/json\b/i.test(contentType))
    throw new UnsupportedMediaTypeException('Send the schedule as application/json.');
}

@Controller('schedules')
export class SchedulesController {
  constructor(@Inject(SchedulesService) private readonly schedules: SchedulesService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(ScanRateLimitGuard)
  async create(
    @Body() body: unknown,
    @Headers('content-type') contentType: string | undefined,
    @Res({ passthrough: true }) res: HeaderResponse,
  ) {
    requireJson(contentType);
    const view = await this.schedules.create(body);
    res.setHeader('Location', view.links.self);
    return view;
  }

  @Get()
  list() {
    return { schedules: this.schedules.list() };
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.schedules.get(id);
  }

  @Patch(':id')
  @UseGuards(ScanRateLimitGuard)
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('content-type') contentType: string | undefined,
  ) {
    requireJson(contentType);
    return this.schedules.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): void {
    this.schedules.remove(id);
  }

  @Get(':id/runs')
  async runs(@Param('id') id: string, @Query() query: unknown) {
    const parsed = RunsQuerySchema.safeParse(query);
    if (!parsed.success)
      throw new BadRequestException({ message: 'Invalid query.', issues: issuesOf(parsed.error) });
    return { runs: await this.schedules.runs(id, parsed.data.limit) };
  }

  /** Starts a run now, outside the cron schedule. Rate-limited like POST /scans. */
  @Post(':id/runs')
  @HttpCode(202)
  @UseGuards(ScanRateLimitGuard)
  async runNow(@Param('id') id: string, @Res({ passthrough: true }) res: HeaderResponse) {
    const run = await this.schedules.runNow(id);
    res.setHeader('Location', run.links.scan);
    return run;
  }

  @Get(':id/latest-diff')
  latestDiff(@Param('id') id: string) {
    return this.schedules.latestDiff(id);
  }
}
