export { createAtEngine, ENGINE_NAME, phasesFor } from './lib/engine.js';
export { AtConfigSchema, parseAtConfig, type AtConfig } from './lib/config.js';
export {
  mapAxTree,
  nameSourceOf,
  axLine,
  axSnippet,
  type AxModel,
  type AxNode,
  type RawAxNode,
} from './lib/ax-tree.js';
export { normalizeName, nameContainsLabel } from './lib/normalize-name.js';
export { REQUIRED_STATES, requiredStateFor } from './lib/required-states.js';
export { reduceAnnouncements, formatAnnouncements } from './lib/announcements.js';
export {
  installAtRecorder,
  type Announcement,
  type ProbeReport,
  type ChangedElement,
} from './lib/recorder.js';
export {
  loadGuidepup,
  guidepupScreenReaderFor,
  confirmWithScreenReader,
  readAloud,
  type ScreenReaderAdapter,
} from './lib/guidepup.js';
export {
  confirmFindings,
  confirmedSpeech,
  expectedSpeech,
  matchSpoken,
  spokenInOrder,
  MAX_CONFIRMED_SPEECH_CHARS,
  MAX_CONFIRMED_SPEECH_LINES,
} from './lib/confirm.js';
export {
  applyReaderVerdict,
  confirmByActions,
  contradictionQuestion,
  judgeReaderTranscript,
  planReaderActions,
  readerPlan,
  MAX_READER_ACTIONS,
  type ReaderAction,
  type ReaderCheck,
  type ReaderPlan,
  type ReaderTranscript,
  type ReaderVerdict,
} from './lib/confirm-actions.js';
export { confirmWithReaderActions } from './lib/reader-actions.js';
export {
  loadLanguageSwitchPicker,
  switcherTarget,
  type LanguageSwitchPicker,
} from './lib/language-switcher.js';
export {
  checkStatusMessages,
  statusActionKind,
  statusActionOf,
  unannouncedTexts,
  type HeardStatus,
  type StatusCheckOptions,
  type StatusCheckResult,
  type StatusTrigger,
} from './lib/status-check.js';
export {
  spokenAround,
  formatSpokenAround,
  AROUND_BEFORE,
  AROUND_AT,
  AROUND_AFTER,
  type AroundStop,
  type SpokenAround,
  type SpokenAroundOptions,
} from './lib/spoken-around.js';
export { readSpokenAround, AROUND_MAX_STOPS, type ReadAroundOptions } from './lib/read-around.js';
export { rules } from './rules/index.js';
export {
  analyzeCaptchas,
  readCaptchaInventory,
  runCaptchaChecks,
  type CaptchaCheckResult,
  type CaptchaInventoryEntry,
} from './lib/captcha-checks.js';
