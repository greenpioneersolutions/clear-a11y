export { createVoiceEngine, ENGINE_NAME } from './lib/engine.js';
export { parseVoiceConfig, VoiceConfigSchema, type VoiceConfig } from './lib/config.js';
export {
  ACTIONABLE_ROLES,
  isActionableRole,
  matchKind,
  normalizeSpeech,
  numberFor,
  resolveCommand,
  spokenPhrases,
  type MatchKind,
  type PhraseOptions,
  type Resolution,
  type SpeechTarget,
} from './lib/speech.js';
export {
  pickNearbyLabel,
  type NearbyInput,
  type NearbyLabel,
  type NearbyPlace,
  type NearbyText,
} from './lib/nearby-label.js';
export type { ClickableInfo, LabelSource, VoiceControl } from './lib/types.js';
export { rules } from './rules/index.js';
