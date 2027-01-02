/**
 * The WCAG 1.4.12 text spacing, as the style sheet engine-visual adds for its text spacing checks
 * (the metrics of the W3C-referenced text spacing bookmarklet): line height 1.5, letter spacing
 * 0.12em and word spacing 0.16em on every element and pseudo-element, and spacing of 2em after
 * paragraphs, all `!important`.
 *
 * Exported for the runner, which adds the same style sheet to every document of a replay when it
 * walks a recorded flow with the spacing on (ADR 0035, Amendment 6). The in-page probe keeps its
 * own copy (it runs in the page and can't import); a unit test keeps the two the same.
 */
export const TEXT_SPACING_CSS =
  '*,*::before,*::after{line-height:1.5!important;letter-spacing:0.12em!important;word-spacing:0.16em!important}p{margin-bottom:2em!important}';
