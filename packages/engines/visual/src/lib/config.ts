import { z } from 'zod';

/** Options under `config.visual`. Every check can be turned off on its own. */
export const VisualConfigSchema = z.looseObject({
  reflow: z.boolean().default(true),
  textResize: z.boolean().default(true),
  textSpacing: z.boolean().default(true),
  contrast: z.boolean().default(true),
  nonTextContrast: z.boolean().default(true),
  /** SC 1.4.1: links in text told apart from the text around them by color alone. */
  linkColor: z.boolean().default(true),
  targetSize: z.boolean().default(true),
  hover: z.boolean().default(true),
  /** SC 2.2.2: moving, blinking or auto-updating content without a pause control. */
  motion: z.boolean().default(true),
  /** SC 2.2.2: animated GIF, APNG and WebP images without a pause control. */
  animatedImages: z.boolean().default(true),
  /**
   * SC 2.3.1: record the page at 30 frames a second of page time and measure general and red
   * flashes (after EA's IRIS). Off by default: it takes several seconds per page. Default state
   * only.
   */
  flash: z.boolean().default(false),
  /** Page time the flash check records (ms). At least one second, at most ten. */
  flashObserveMs: z.number().int().min(1_000).max(10_000).default(3_000),
  /** SC 1.3.4: content restricted to portrait or landscape. */
  orientation: z.boolean().default(true),
  /** How long the page is watched for script-driven motion (ms). */
  motionObserveMs: z.number().int().positive().default(2_100),
  /** Longer watch when a carousel, slideshow or ticker is on the page without a running animation (ms). */
  motionCarouselObserveMs: z.number().int().positive().default(5_500),
  /**
   * Text-contrast candidates always measured per page view (two screenshots each): text on
   * non-solid backgrounds, placeholders, `::before`/`::after` text, gradient text and symbols, one
   * per color pair first. Up to four times as many while time allows: half the time left for text
   * axe-core asks about, a quarter for the other kinds (#574). `0` switches text contrast off.
   */
  maxContrastCandidates: z.number().int().nonnegative().default(40),
  maxNonTextCandidates: z.number().int().nonnegative().default(40),
  /**
   * SC 1.4.3 in hover and focus states (#188): the most style groups of links, buttons and other
   * controls whose text is measured while hovered and while focused from the keyboard, per page
   * (the page's own state only). A cheap pre-pass forces `:hover` and `:focus` in CSS on one
   * control of each resting style first; only groups whose text looks different in a state, and
   * controls with their own hover or focus listeners, are measured (a pointer move, a focus and
   * two screenshots per changed state), within a fifth of the time left (at most 15 s). `0`
   * switches the check off; it is also off when `contrast` is `false`.
   */
  maxHoverFocusContrast: z.number().int().nonnegative().default(40),
  /**
   * Hover/focus triggers exercised per page state (each costs about 3 seconds). Triggers are
   * grouped by component and one of each component is tested first.
   */
  maxHoverTriggers: z.number().int().nonnegative().default(6),
  /**
   * How long hover or focus content must stay visible on its own (ms). The time passes on a
   * controlled clock in the page, so the check doesn't wait for it.
   */
  hoverPersistMs: z.number().int().positive().default(10_000),
  /**
   * Selectors of small targets that have an equivalent, large-enough control elsewhere on the
   * page (SC 2.5.8 "equivalent" exception). Matching failures become needs-review.
   */
  targetSizeEquivalent: z.array(z.string()).default([]),
  /**
   * SC 2.5.8: measure targets again at a phone width (375 x 812 CSS px), where many layouts
   * shrink or pack their controls. Off by default until its cost is benchmarked (#207). Pages
   * scanned at 480 px wide or less skip it: they are already that narrow.
   */
  targetSizeNarrow: z.boolean().default(false),
});

export type VisualConfig = z.infer<typeof VisualConfigSchema>;

export function parseVisualConfig(section: unknown): VisualConfig {
  return VisualConfigSchema.parse(section ?? {});
}
