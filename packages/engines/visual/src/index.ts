export { createVisualEngine, ENGINE_NAME } from './lib/engine.js';
export { VisualConfigSchema, parseVisualConfig, type VisualConfig } from './lib/config.js';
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
  type Box,
  type TextBox,
} from './lib/geometry.js';
export {
  hiddenOverflow,
  newlyClipped,
  type ClipMeasure,
  type NewClip,
  type NewClipOptions,
} from './lib/clipping.js';
export { effectiveGrowth, type FontMeasure, type TextSizeSample } from './lib/text-size.js';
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
export { rules } from './rules/index.js';
