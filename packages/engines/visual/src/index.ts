export { createVisualEngine, ENGINE_NAME } from './lib/engine.js';
export { VisualConfigSchema, parseVisualConfig, type VisualConfig } from './lib/config.js';
export { TEXT_SPACING_CSS } from './lib/text-spacing-style.js';
export {
  blend,
  contrastRatio,
  isLargeText,
  parseCssColor,
  relativeLuminance,
  textContrastThreshold,
  type Rgba,
} from './lib/color.js';
export {
  failsSpacing,
  intersection,
  isUndersized,
  newOverlaps,
  overlappingPairs,
  overlaps,
  textBoxesOverlap,
  type Box,
  type TextBox,
} from './lib/geometry.js';
export {
  classifyNewClips,
  hiddenOverflow,
  isCleanTruncation,
  newlyClipped,
  type ClassifiedClip,
  type ClipMeasure,
  type NewClip,
  type NewClipOptions,
} from './lib/clipping.js';
export { clipCause, type ClipCause, type Declarations } from './lib/clip-cause.js';
export {
  detectTextSpacingInlineImportant,
  type InlineSpacingMeasure,
} from './rules/text-spacing-inline-important.js';
export {
  effectiveGrowth,
  scaledLineHeight,
  type FontMeasure,
  type TextSizeSample,
} from './lib/text-size.js';
export { zoomLayouts, type ZoomLayout } from './lib/resize.js';
export {
  diffMask,
  glyphContrast,
  percentile,
  type GlyphContrast,
  type RgbaImage,
} from './lib/pixels.js';
export { decodePng } from './lib/png.js';
export {
  readImageAnimation,
  totalPlayMs,
  type ImageAnimation,
  type ImageFormat,
} from './lib/image-frames.js';
export {
  analyzeFlashes,
  AREA_LIMIT_PX,
  FLASH,
  type CellRecording,
  type FlashMeasure,
} from './lib/flash-analysis.js';
export { decodeGif, gifFrameAt, type DecodedGif } from './lib/gif-decode.js';
export {
  coverConfirmed,
  gapBetween,
  pathSamples,
  pickTriggers,
  pointerPath,
  triggerGroups,
  type HoverMode,
  type PointerPath,
  type TriggerPick,
} from './lib/hover-analysis.js';
export { installHoverClock, type ClockHost, type HoverClock } from './lib/hover-clock.js';
export {
  hoverZoomLayouts,
  isCutOff,
  offScreenPart,
  onScreenPart,
  triggersForLayout,
  type HoverZoomLayout,
  type OffScreenPart,
} from './lib/hover-zoom.js';
export { rules } from './rules/index.js';
