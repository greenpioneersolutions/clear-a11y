/**
 * The 1.4.5 images-of-text signals as pure functions, with no browser or Playwright code, so other
 * layers can use them on what they read: the repo layer (`@clear-a11y/repo`) runs them on `<img>`
 * elements in JSX, Vue and Angular templates and on SVG files in the repo. `textLikelihood` scores
 * decoded RGBA pixels for how much they look like printed words (#210, item 2). Import from
 * `@clear-a11y/engine-at/images-of-text`.
 */
export { hasWords, plainWords } from './lib/alt-words.js';
export { svgTextOf } from './lib/svg-text.js';
export {
  MAX_SCORE_PIXELS,
  textLikelihood,
  type PixelImage,
  type TextLikelihood,
} from './lib/pixel-text.js';
export {
  IMAGE_OF_TEXT_QUESTION,
  confidenceWithPixels,
  fileNameSaysText,
  fileNameWords,
  imageOfTextRule,
  isExempt,
  pixelTextCandidate,
  readsAsSentence,
  type ImageOfTextSignal,
} from './rules/image-of-text.js';
