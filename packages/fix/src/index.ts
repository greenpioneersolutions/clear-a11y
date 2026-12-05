export { applyEdits, type ApplyResult } from './lib/edits.js';
export { addedLines, changeCounts, diffLines, unifiedDiff } from './lib/diff.js';
export { checkPatch, GUARD_RULES, type GuardResult, type GuardRule } from './lib/guard.js';
export { selectTargets, type FixTarget, type SelectOptions, type Selection } from './lib/select.js';
export {
  createScratchWorktree,
  MAX_COPY_BYTES,
  MAX_COPY_FILES,
  SKIPPED_DIRS,
  type ScratchWorktree,
} from './lib/workspace.js';
export {
  BLOCKING_TIERS,
  verifyPatch,
  type RetestFn,
  type Verification,
  type VerifyOptions,
} from './lib/verify.js';
export {
  AlreadyProposedError,
  FIX_BRANCH_PREFIX,
  GitHubPullRequests,
  gitPrefix,
  originRepo,
  repoSlugFromRemote,
  type PullRequestInput,
  type PullRequestResult,
} from './lib/github.js';
export { commitMessage, pullRequestBody, pullRequestTitle } from './lib/pr.js';
export {
  draftInput,
  fixName,
  fixSummaryMarkdown,
  fixSummaryText,
  reportRepoRoot,
  runFix,
  writeContextBundles,
  type FixItem,
  type FixOptions,
  type FixOutcome,
  type FixRun,
} from './lib/run.js';
