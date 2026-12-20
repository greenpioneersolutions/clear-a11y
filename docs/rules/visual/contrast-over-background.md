---
id: visual/contrast-over-background
title: Low contrast text over an image or gradient
engine: engine-visual
wcag: [1.4.3]
tier: violation
---

# Low contrast text over an image or gradient

**Rule:** `visual/contrast-over-background` · **WCAG:** 1.4.3 · **Tier:** `violation` (median fails) / `likely` (part fails) · **Engine:** `engine-visual`

## What it catches

Text on a background image, a gradient or an overlapping element where the real rendered pixels behind the letters don't give enough contrast: 4.5:1 for normal text, 3:1 for large text (at least 24px, or at least 18.66px and bold).

Rules scanners like axe can only compute contrast against a solid background color, so for these cases they ask for a manual review (or, worse, use a fallback `background-color` that is never painted). This rule measures the pixels.

## Who it affects

People with low vision or color vision deficiencies, and anyone reading in bright light.

## How it's measured

1. **Candidates.** Text elements whose background axe cannot determine:
   - an ancestor up to the first opaque background has a `background-image` (image or gradient);
   - another element (an image, video, canvas or painted box) sits between the text and its opaque ancestor at the text's position;
   - another element covers part of the text (an open tooltip over a paragraph): only the visible letters are measured;
   - the text's box is drawn over other content (an absolutely positioned tooltip or popover).

   Text on a plain solid background in normal flow is left to axe, so findings are not duplicated. Content that is only symbols (an arrow link `→`, a check mark `✓`) is measured on any background, but against the 3:1 non-text bar and reported as [`visual/symbol-contrast`](symbol-contrast.md), not here. Text that isn't rendered (inside a closed `<details>`, under `content-visibility: hidden`, behind an open modal) is skipped.

   Candidates come from the page as people see it: the regular DOM, every open shadow root (web components) and every same-origin frame (`srcdoc`, `about:blank` or a page on the same origin). A host's or frame's own styles count for the text inside it: a frame under `opacity: 0`, or a background image on the element around a web component, is taken into account. Text in a frame is placed in the top page's coordinates and captured only where the frame shows it.

2. **Two screenshots** of the text's box at device scale 1: one as is, one with `color: transparent` on the element (transitions disabled). Pixels that differ are the glyph pixels; the second shot is the exact background under every one of them. The element is scrolled into view (inside any scrolling dialog or list too) and both shots are taken from the screen, so text in an open modal `<dialog>` or other fixed content is measured where people see it. Afterwards, the page and every dialog or list that scrolls inside itself are put back where they were.
3. **Per-pixel contrast.** For each glyph pixel, the text color (with its alpha and the element's effective opacity) is composited over the background pixel under it, and the WCAG contrast ratio is computed. Using the background _under_ each glyph, rather than anti-aliased glyph edges, avoids underestimating contrast.

   The text color can be in any form the browser reports: `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` and `color()` in every CSS Color 4 space (`srgb`, `srgb-linear`, `display-p3`, `a98-rgb`, `prophoto-rgb`, `rec2020`, `xyz`, `xyz-d50`, `xyz-d65`). Chromium reports `color-mix()` and relative colors (`oklch(from var(--brand) ...)`) in one of these forms, and Tailwind CSS v4 writes its palette in `oklch`. Each is converted to sRGB with the CSS Color 4 formulas; a color outside the sRGB gamut is clipped per channel, which matches what Chromium paints on an sRGB screen. A color that still can't be read (a system color, for example) is skipped.

4. **Verdict.** If the median ratio fails the threshold, most of the text is hard to read: `violation`. If only the worst 10% fails (part of the text crosses a light area), `likely`. Fewer than 20 glyph pixels: no verdict.

Evidence: median, 10th percentile and worst ratio, the threshold, font size and weight, the text color as the browser reports it, and a screenshot crop. A text box larger than 1200 × 300 px, or larger than the screen or than the frame it is in, is measured on the part that fits, and such a measurement is never recorded as a verified pass.

Text in a shadow root or a frame is named the way engine-static names axe-core's targets there: the host's or frame's selector, then the selector inside it, joined with `>>>` (`#spring-promo >>> #promo-title`, `#promo-frame >>> #frame-title`). So a verified pass settles axe's question for the same text.

**Verified passes.** When the text passes and the screenshot covered all of it (and at least 20 glyph pixels were measured), the engine records a verified pass for SC 1.4.3 ([ADR 0003](../../adr/0003-engine-pass-records.md)). The runner then drops axe's `static/color-contrast` `needs-review` question for the same element and state ("background could not be determined"), and lists it under `resolved` in the report with these measurements.

**Gaps are reported, not hidden.** Text the measurement can't handle yet is not passed silently. When the page shows text with `background-clip: text` (gradient text) or a transparent fill, or a text color the engine can't read, the page view is marked incomplete for this rule ([ADR 0026](../../adr/0026-run-analytics-v2.md), reason `incomplete`). When more candidates are left after the cap, it is marked with reason `cap`. Reports, diffs and retests then don't count findings missing there as fixed.

**Limits.** Gradient text and transparent fills are not measured yet (see above), and neither are placeholder text and text drawn with `::before` or `::after`. Text shadows are counted as part of the background under the glyphs (a dark halo improves the measured contrast, as it does for readers). Up to 40 candidates per page by default (`visual.maxContrastCandidates`), counted in page order with shadow-root and frame content in its place. Symbol-only content takes only the slots that text on images, gradients and overlaps leaves free. Cross-origin frames and closed shadow roots are not reachable from the page and are not measured. Text in a frame on a plain solid background is not a candidate, and axe-core runs only in the top document, so no engine checks that text yet. A finding in a frame has no screenshot crop yet: the measurement is in the evidence data.

## How to fix

Give the text a background it can rely on:

```css
/* A scrim between the photo and the text */
.hero {
  background-image: linear-gradient(rgb(0 0 0 / 0.6), rgb(0 0 0 / 0.6)), url(photo.jpg);
}
/* Or a solid panel behind the text */
.caption {
  background: #1c3d5a;
  color: #fff;
}
```

Check the contrast against the lightest (or darkest) part of the image that sits behind the letters, not the average.

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). The Understanding document notes that for text over images, the contrast is measured against the background around the letters.

## Examples

- Barrier: [`fixtures/site/visual/contrast-over-background.html`](../../../fixtures/site/visual/contrast-over-background.html) (white text on a pale local photo), [`fixtures/site/visual/contrast-over-image.html`](../../../fixtures/site/visual/contrast-over-image.html) (white text on a pale gradient), [`fixtures/site/visual/contrast-modern-color.html`](../../../fixtures/site/visual/contrast-modern-color.html) (a near-white `oklch` heading on a pale gradient), [`fixtures/site/visual/contrast-in-shadow-root.html`](../../../fixtures/site/visual/contrast-in-shadow-root.html) (inside a web component's shadow root), [`fixtures/site/visual/contrast-in-frame.html`](../../../fixtures/site/visual/contrast-in-frame.html) (inside a same-origin frame)
- Correct pattern: [`fixtures/site/visual/contrast-over-background-ok.html`](../../../fixtures/site/visual/contrast-over-background-ok.html), [`fixtures/site/visual/ok.html`](../../../fixtures/site/visual/ok.html) (white text on a dark gradient passes), [`fixtures/site/visual/contrast-modern-color-ok.html`](../../../fixtures/site/visual/contrast-modern-color-ok.html) (`oklch` and `color-mix()` text that passes), [`fixtures/site/visual/contrast-in-shadow-root-ok.html`](../../../fixtures/site/visual/contrast-in-shadow-root-ok.html), [`fixtures/site/visual/contrast-in-frame-ok.html`](../../../fixtures/site/visual/contrast-in-frame-ok.html)
