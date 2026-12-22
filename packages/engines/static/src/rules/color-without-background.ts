import type { RuleMeta } from '@clear-a11y/core';

export const colorWithoutBackgroundRule: RuleMeta = {
  id: 'static/color-without-background',
  engine: 'engine-static',
  wcag: ['1.4.3', '1.4.8'],
  tier: 'needs-review',
  title: 'Text color set without a background color',
  description:
    "The page sets colors with HTML attributes (`<font color>`, `<body text>`, `bgcolor`, a `background` image), and an element with visible text gets only half of a pair from them: a text color with no background color, a background color with no text color, or a background image with no background color. W3C failure F24. When a reader's own colors (a user style sheet, browser color settings) replace one half of a pair and not the other, text can end up on a background it was never paired with, such as the reader's white text on the page's white table.",
  fix: 'Set colors in CSS, and set the text color and the background color together on the same element: `body { color: #1a1a1a; background-color: #fff; }`. Give every element that sets a background color a text color too, and every background image a background color the text can be read on when the image is off.',
};

/** What the page says about one element that sets a color with an HTML attribute. */
export interface ColorAttributeInput {
  /** Text color set in HTML: `color` on `<font>` or `<basefont>`, `text` on `<body>`. */
  htmlText?: string;
  /** Background color set in HTML: `bgcolor`, when the browser draws it. */
  htmlBackground?: string;
  /** Background image set in HTML: `background`, when the browser draws it. */
  htmlImage?: string;
  /** The element draws a background color (from HTML or CSS, not transparent). */
  drawsBackgroundColor: boolean;
  /** The element draws a background image (from HTML or CSS). */
  drawsBackgroundImage: boolean;
  /** The element sets its own text color: in HTML, or in CSS (its color differs from its parent's). */
  setsTextColor: boolean;
  /** The element shows visible text. */
  hasText: boolean;
}

/** Which half of a color pair an element leaves unset. */
export type ColorPairGap =
  /** A text color with no background color or image on the same element. */
  | 'text-without-background'
  /** A background color with no text color on the same element. */
  | 'background-without-text'
  /** A background image with no background color on the same element. */
  | 'image-without-background-color';

/**
 * Pure analysis for static/color-without-background (F24). Reads only colors set with HTML
 * attributes, element by element, as F24's test does: an element with visible text that sets a
 * text color in HTML but draws no background, sets a background image in HTML with no background
 * color, or sets a background color in HTML with no text color of its own. A `<body>` with both
 * `text` and `bgcolor` is a complete pair. Colors set only in CSS are never read here: CSS colors
 * are inherited by design (`body { color }` on the browser's default white is the usual case), so
 * a per-element test of them would ask about almost every page.
 */
export function colorPairGap(input: ColorAttributeInput): ColorPairGap | null {
  if (!input.hasText) return null;
  const text = Boolean(input.htmlText);
  const background = Boolean(input.htmlBackground);
  const image = Boolean(input.htmlImage);
  if (!text && !background && !image) return null;
  if (text && !input.drawsBackgroundColor && !input.drawsBackgroundImage) {
    return 'text-without-background';
  }
  if (image && !input.drawsBackgroundColor) return 'image-without-background-color';
  if ((background || image) && !input.setsTextColor) return 'background-without-text';
  return null;
}
