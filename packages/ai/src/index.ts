export {
  createAiEngine,
  prepareRequest,
  ENGINE_NAME,
  SYSTEM_PROMPT_VERSION,
  type AiEngine,
  type AiEngineOptions,
  type PreparedRequest,
} from './lib/engine.js';
export {
  AiOptionsSchema,
  parseAiOptions,
  JUDGE_IDS,
  NATIVE_JUDGE_IDS,
  isNativeJudgeId,
  DEFAULT_API_KEY_ENV,
  CLI_TOOLS,
  type CliTool,
  type AiOptions,
  type AiOptionsInput,
  type JudgeId,
} from './lib/config.js';
export { AiConfigError, AiProviderError } from './lib/errors.js';
export { createProvider, noneProvider } from './lib/providers/index.js';
export {
  createAnthropicProvider,
  anthropicBody,
  ANTHROPIC_DEFAULT_MODEL,
  ANTHROPIC_VERSION,
} from './lib/providers/anthropic.js';
export {
  createOpenAiProvider,
  createAzureProvider,
  chatCompletionsBody,
} from './lib/providers/openai.js';
export { createOllamaProvider, ollamaBody } from './lib/providers/ollama.js';
export {
  createCliProvider,
  checkCli,
  judgeLockdown,
  LOCKDOWN_PROBE,
  type CliCheckResult,
  type LockdownResult,
} from './lib/providers/cli/index.js';
export { createMockProvider, uncertainResponse, matchesPartial } from './lib/providers/mock.js';
export type {
  AiProvider,
  CompletionImage,
  CompletionRequest,
  CompletionResponse,
  FetchLike,
  MockRecording,
  ProviderDeps,
} from './lib/providers/types.js';
export { recordingKey, normalizeInput, stableStringify } from './lib/recording-key.js';
export { loadPrompt, parsePromptFile, type PromptFile } from './lib/prompts.js';
export { buildPrompt, delimitPageData, splitDataBlocks, PAGE_DATA_TAG } from './lib/delimit.js';
export { parseVerdict, VerdictSchema, VERDICT_JSON_SCHEMA, type Verdict } from './lib/verdict.js';
export { findInstructionLikeText, INSTRUCTION_PATTERNS } from './lib/injection-guard.js';
export { verdictToFinding, decide, type JudgeOutcome } from './lib/to-finding.js';
export { JUDGES, judgeById, engineNameOf, ruleIdOf, rules } from './lib/judges/index.js';
export type { Judge, Candidate, SelectOptions } from './lib/judges/types.js';
export { isAmbiguousLabelInName } from './lib/judges/label-in-name.js';
export { isGenericLinkText, pickLinkCandidates, hrefForModel } from './lib/judges/link-purpose.js';
export { pickDescriptiveCandidates, descriptiveScore } from './lib/judges/descriptive.js';
export { isFormInvalidState, dedupeErrors } from './lib/judges/error-clarity.js';
export { contrastRatio, pickColorOnlyCandidates } from './lib/judges/color-only.js';
export { analyzePath, isBackwardMove, sequentialOrder } from './lib/judges/focus-order.js';
export { fileNameOf } from './lib/judges/alt-text.js';
export * from './lib/personas/index.js';
export {
  draftFix,
  prepareFixRequest,
  fixRecordingInput,
  FixAnswerSchema,
  FixEditSchema,
  FIX_ANSWER_JSON_SCHEMA,
  FIX_JUDGE,
  FIX_PROMPT_ID,
  FIX_PROMPT_VERSION,
  FIX_SYSTEM_PROMPT_ID,
  FIX_SYSTEM_PROMPT_VERSION,
  MAX_FIX_EDITS,
  type FixAnswer,
  type FixDraft,
  type FixDraftInput,
  type FixEdit,
  type FixProblem,
  type PreparedFixRequest,
} from './lib/fix/draft.js';
export {
  createNativeAiEngine,
  nativeAiRules,
  nativeLabelJudge,
  nativeLabelWcag,
  describeNativeNode,
  NATIVE_AI_ENGINE_NAME,
  type NativeAiEngine,
} from './lib/native/engine.js';
export {
  selectNativeLabelCandidates,
  snapshotCropper,
  MAX_NATIVE_LABEL_CANDIDATES,
  type NativeLabelCandidate,
  type NativeLabelInput,
  type NativeLabelSelectOptions,
  type NodeCropper,
} from './lib/native/candidates.js';
