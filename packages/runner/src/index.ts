export * from './benchmark/index.js';
export { scan, scanUrls, createScanner, VERSION } from './scan.js';
export type {
  ScanOptions,
  ScanProgress,
  ScanUrlsOptions,
  ScannerOptions,
  Scanner,
  PageScanResult,
} from './scan.js';
export * from './watch/index.js';
export {
  ENGINE_REGISTRY,
  createEngines,
  engineKeys,
  type EngineRegistration,
  type EngineShared,
} from './engines.js';
export {
  createStateExplorer,
  exploreStates,
  noStates,
  type DiscoveredState,
  type StateDiscoverer,
  type StateExplorerOptions,
} from './states.js';
export {
  dropStateDuplicates,
  finalizeFindings,
  mergeOverlappingRules,
  OVERLAPPING_RULES,
} from './dedupe.js';
export { allRules } from './rules.js';
export {
  collapseTitleQuestions,
  duplicateTitleGroups,
  pageTitleDuplicateRule,
  pageTitleRouteUnchangedRule,
  RUNNER_ENGINE,
  siteTitlePass,
  type PageTitleView,
} from './page-titles.js';
export {
  blockRepetition,
  repeatedBlockPass,
  type BlockRepetition,
  type PageControlNames,
} from './repeated-blocks.js';
export {
  compareDestinations,
  documentKey,
  linkDestinationPass,
  suggestedLinkTexts,
  type DestinationComparison,
  type DestinationPage,
  type DestinationVerdict,
} from './link-destinations.js';
export { staleTitleFindings, titleChecksSelected, titleViewsOfSteps } from './title-steps.js';
export { readConfigFile } from './config-file.js';
export { scanRepo, waitForStory, REPO_RUNTIME_ENGINE } from './repo.js';
export type { RepoScanOptions, RepoRuntimeSummary, FullRepoScanResult } from './repo.js';
export * from './keyboard-walk.js';
export * from './analytics/index.js';
export { assertLandedOnTarget } from './egress.js';
export * from './retest/index.js';
export {
  scanLivePage,
  splitEngines,
  viewportName,
  viewportOf,
  contextSession,
  interactiveScannerOptions,
  type LivePageScanOptions,
  type LivePageScanResult,
} from './live.js';
export { incompleteFamiliesField, orderFamilies } from './incomplete-families.js';
export { runEngine, takeDocuments, type EngineOutput } from './run-engine.js';
export { buildIndexEntry, type IndexEntryContext, type IndexEntryResult } from './scan-index.js';
export {
  computeCoverage,
  pagesInIndex,
  DEFAULT_COVERAGE_MAX_AGE_DAYS,
  type CoverageOptions,
  type CoverageResult,
} from './coverage.js';
export { discoverPages, type DiscoverDeps, type DiscoveredPages } from './discover.js';
export {
  sampleSite,
  type SampleSiteDeps,
  type SampleSiteOptions,
  type SiteSample,
} from './sample.js';
export * from './app/index.js';
export { checkCli, CLI_TOOLS, type CliCheckResult, type CliTool } from '@clear-a11y/ai';
