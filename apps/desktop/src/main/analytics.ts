import { AnalyticsConfigSchema } from '@clear-a11y/core';
import type { ReviewSession } from '@clear-a11y/review';
import { reportRun, type ReportRunOptions } from '@clear-a11y/runner';
import type { Settings } from '../shared/api-types.js';

export interface ReviewOutcomeCounts {
  confirmed: number;
  rejected: number;
  skipped: number;
  manual: number;
}

/** Counts only: how many verdicts of each kind, plus findings the reviewer logged by hand. */
export function reviewOutcomeCounts(session: ReviewSession): ReviewOutcomeCounts {
  const counts: ReviewOutcomeCounts = {
    confirmed: 0,
    rejected: 0,
    skipped: 0,
    manual: session.manual.length,
  };
  for (const v of Object.values(session.verdicts)) counts[v.verdict] += 1;
  return counts;
}

export interface SendReviewEventDeps {
  env?: NodeJS.ProcessEnv;
  fetch?: ReportRunOptions['fetch'];
  warn?: (line: string) => void;
}

/**
 * Sends one `desktop` run event with the review's verdict counts. Does nothing (no network call)
 * unless the user set an analytics endpoint. It carries no findings, pages or text, and never
 * throws.
 */
export async function sendReviewEvent(
  session: ReviewSession,
  settings: Pick<Settings, 'analytics'>,
  deps: SendReviewEventDeps = {},
) {
  return reportRun({
    result: {
      tool: session.source.tool,
      finishedAt: session.updatedAt,
      pages: [],
      errors: [],
      findings: [],
    },
    source: 'desktop',
    scope: 'partial',
    target: 'url',
    review: reviewOutcomeCounts(session),
    analytics: AnalyticsConfigSchema.parse(settings.analytics),
    // The app's working folder is arbitrary (and may sit inside some unrelated repo), so never
    // read git info from it. The repo name comes only from `analytics.repo`.
    gitDir: process.cwd(),
    git: async () => undefined,
    ...(deps.env ? { env: deps.env } : {}),
    ...(deps.warn ? { warn: deps.warn } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
}
