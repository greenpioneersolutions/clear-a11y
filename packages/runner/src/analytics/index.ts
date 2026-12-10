export {
  buildRunEvent,
  type RunEventContext,
  type RunEventInput,
  type RunNarrowing,
} from './event.js';
export { splitByTarget } from './split.js';
export { enginesNarrowedByConfig, optInFromConfig } from './config-coverage.js';
export type { ScanTargetKind } from './config-coverage.js';
export {
  crawlCapped,
  repoRuntimeGaps,
  scanNarrowing,
  scanScope,
  type RepoRuntimeGaps,
  type ScanNarrowingFlags,
} from './scope.js';
// Renamed at the package root: the benchmark exports its own `pageKey` (audit page URLs).
export {
  coveredPageKeys,
  coveredPageViews,
  hashPage,
  pageKey as analyticsPageKey,
  pageViewCoverage,
  type PageViewCoverage,
} from './page-hash.js';
export { detectGitInfo, repoNameFromRemote, runGit, type GitInfo, type GitRunner } from './git.js';
export {
  ANALYTICS_TIMEOUT_MS,
  analyticsOffReason,
  reportRun,
  sendRunEvent,
  type ReportRunOptions,
  type ReportRunOutcome,
  type SendOutcome,
  type SendRunEventOptions,
} from './send.js';
