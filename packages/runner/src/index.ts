export * from './benchmark/index.js';
export { scan, scanUrls, createScanner, sendsPageContent, VERSION } from './scan.js';
export {
  askGit,
  flowStopMessage,
  flowViewports,
  formatFlowSummary,
  loadFlowFiles,
  prepareFlows,
  readFlowSecrets,
  redactFinding,
  redactingLogger,
  redactScanResult,
  secretsFileGitProblem,
  type GitAnswer,
  type PreparedFlow,
} from './flows.js';
export {
  carriedAfter,
  createStepRestorer,
  discoveryMayReset,
  FLOW_MAX_STATES,
  flowDeadlineExtensionMs,
  flowReplayOrder,
  flowTypes,
  LATE_FLOW_ENGINES,
  journeyWanted,
  mayRestore,
  mostReplaysPerViewport,
  planFlowStep,
  replayedPageProblem,
  replayShares,
  slotAllowance,
  stepReplayBudgetMs,
  stepReplays,
  type FlowReplaySlot,
  type FlowStepPlan,
  type JourneyReplay,
  type JourneyReplayInput,
  type StepReplays,
  type StepRestore,
  type StepRestorer,
  type StepRestorerInput,
} from './flow-restore.js';
export {
  flowBudgetMs,
  laterStepReplays,
  pageChangedProblem,
  replayWarning,
  runFlows,
  setupFlows,
  type FlowSetup,
} from './flow-run.js';
export {
  actsOnTarget,
  blockedReason,
  nextScanStep,
  runTextSpacingJourney,
  stepBlockedFinding,
  stepBlockedState,
  stepEvidenceText,
  TEXT_SPACING_JOURNEY,
  TEXT_SPACING_JOURNEY_RULES,
  textSpacingJourneyEnabled,
  textSpacingJourneyRules,
  textSpacingStepBlockedRule,
  waitsToShow,
  type BlockedReason,
  type JourneyGate,
  type JourneyOutcome,
  type JourneyPageReads,
  type StepTargetIdentity,
  type StepTargetState,
  type TargetMeasure,
  type TextSpacingJourneyInput,
} from './text-spacing-journey.js';
export {
  identifyStepTarget,
  journeyPageReads,
  measureStepTarget,
} from './text-spacing-journey-page.js';
export { addReplayStyle, installReplayStyle, REPLAY_STYLE_ID } from './replay-style.js';
export { parityMetric, type PageKeyboardParity } from './state-parity.js';
export type {
  FlowStepJourney,
  FlowStepScanResult,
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
  attachImageText,
  createLazyOcrEngine,
  OCR_ENGINE,
  OCR_MISSING_MESSAGE,
  ocrRules,
} from './ocr.js';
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
  DEFAULT_SIZE_TARGETS_LISTED,
  finalizeFindings,
  groupDefaultSizeTargets,
  mergeOverlappingRules,
  OVERLAPPING_RULES,
  settleOverlapsWithPasses,
  SETTLING_RULES,
} from './dedupe.js';
export { allRules } from './rules.js';
export {
  collapseTitleQuestions,
  duplicateTitleGroups,
  normalizeTitle,
  pageKey,
  pageTitleDuplicateRule,
  pageTitleRouteUnchangedRule,
  RUNNER_ENGINE,
  shortPath,
  siteTitlePass,
  type PageTitleView,
} from './page-titles.js';
export {
  incomingLinkTexts,
  incomingLinkTitlePass,
  pageTitleUnlikeLinksRule,
  type IncomingLink,
  type PageLinksView,
} from './incoming-link-titles.js';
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
export {
  consistencyCheckEnabled,
  consistencyRules,
  linkKey,
  namesConsistent,
  siteConsistencyPass,
  toConsistencyView,
  type PageConsistencyView,
} from './consistency.js';
export { readConsistencyView } from './consistency-page.js';
export {
  multipleWaysFindings,
  multipleWaysPass,
  multipleWaysRules,
  processStepOf,
  type PageWayMarkers,
} from './multiple-ways.js';
export {
  flowFormJourneyFindings,
  formJourneyCheckEnabled,
  formJourneyFindings,
  formJourneyPass,
  formJourneyRules,
  type PageForm,
  type PageFormView,
} from './form-journey.js';
export { readFormJourneyView } from './form-journey-page.js';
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
  readCoverageSample,
  DEFAULT_COVERAGE_MAX_AGE_DAYS,
  type CoverageOptions,
  type CoverageResult,
  type CoverageSample,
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
export {
  compareWalks,
  createZoomWalkCheck,
  foldTabWalkLosses,
  isTabWalkTiming,
  lossFinding,
  lossMessage,
  lossQuestion,
  lossTier,
  nameKey,
  pickToggles,
  reflowTabStopLostRule,
  stopSight,
  tabWalkZoomRules,
  textResizeTabStopLostRule,
  toPathStop,
  zoomWalkBudgetMs,
  zoomWalkCheckEnabled,
  zoomWalkOptions,
  DEFAULT_ZOOM_WALK_MAX_STOPS,
  REFLOW_LAYOUT,
  TAB_WALK_TIMING,
  type ComparedStop,
  type StopSight,
  type TabStopLoss,
  type TabWalkPart,
  type TabWalkSkip,
  type TabWalkTiming,
  type ToggleFact,
  type WalkComparison,
  type WalkView,
  type ZoomMode,
  type ZoomWalkDeps,
  type ZoomWalkOptions,
} from './tab-walk-zoom.js';
export { textFollowsSetting, withDefaultTextSize, zoomWalkPageDeps } from './tab-walk-zoom-page.js';
export {
  applyMenuReplays,
  isMenuKind,
  isMenuLike,
  isReflowMenuCandidate,
  menuReplayRecord,
  menuVerdict,
  missingItems,
  pageMissing,
  raiseStillMissing,
  reflowMenuBudgetMs,
  reflowMenuCheckEnabled,
  reflowMenuPass,
  LISTED_MAX,
  MAX_MENU_STATES,
  MENU_STATE_KINDS,
  REFLOW_MENU_RULE,
  type MenuReplay,
  type MenuStateView,
  type MenuVerdict,
  type MissingItem,
  type PageReplays,
  type ReflowMenuDeps,
} from './reflow-menu.js';
export { reflowMenuPageDeps, shownItems, triggerNameOf } from './reflow-menu-page.js';
export {
  bypassNavigationCheckEnabled,
  bypassNavigationVerdict,
  createBypassNavigationCheck,
  firstDefaultView,
  jumpEvidence,
  jumpsSentence,
  menuHeadingFinding,
  navigationPassData,
  needsNavigationCheck,
  reachesContent,
  BYPASS_NAVIGATION_CONFIDENCE,
  BYPASS_NAVIGATION_RULE,
  BYPASS_WALK_STOPS,
  HEADING_PRESSES,
  type BlockHeadingFacts,
  type BlockView,
  type BypassNavigationDeps,
  type BypassNavigationVerdict,
  type LandingFacts,
} from './bypass-navigation.js';
export {
  blockHeadingFacts,
  bypassNavigationPageDeps,
  bypassNavigationPrecheck,
} from './bypass-navigation-page.js';
