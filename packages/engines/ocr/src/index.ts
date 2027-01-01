export {
  createOcrEngine,
  ENGINE_NAME,
  MAX_OCR_IMAGES,
  OCR_BUDGET_MS,
  type OcrEngineOptions,
} from './lib/engine.js';
export {
  createTesseractReader,
  ENGLISH_MODEL,
  isRemotePath,
  offlineWorkerPath,
  resolveLangPath,
  wordsOfPage,
  type OcrReader,
  type TesseractReaderOptions,
} from './lib/reader.js';
export {
  confidentWords,
  meanConfidence,
  MIN_WORD_CONFIDENCE,
  MIN_WORD_LETTERS,
  MIN_WORDS,
  missingFrom,
  MAX_OCR_TEXT,
  normalizeWord,
  ocrText,
  wordsOf,
  type OcrWord,
} from './lib/words.js';
export {
  captionHoldsText,
  isExempt,
  leftOutBeforeOcr,
  namesSite,
  type OcrImageContext,
} from './lib/exclusions.js';
export { ocrClip, MAX_CAPTURE_SIDE, type OcrClip } from './lib/capture.js';
export {
  imageTextNotInAltRule,
  judgeImageText,
  type ImageTextInput,
  type ImageTextVerdict,
} from './rules/image-text-not-in-alt.js';
export { rules } from './rules/index.js';
