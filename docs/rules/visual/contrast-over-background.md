---
id: visual/contrast-over-background
title: Low contrast text over an image or gradient
engine: engine-visual
wcag: [1.4.3]
tier: violation
---

# Low contrast text over an image or gradient

**Rule:** `visual/contrast-over-background` · **WCAG:** 1.4.3 · **Tier:** `violation` (median fails; over a moving background, in every frame) / `likely` (part fails, or some frames) · **Engine:** `engine-visual`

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
   - the text's box is drawn over other content (an absolutely positioned tooltip or popover);
   - gradient text: the glyphs show the element's own background (an image or gradient) through a transparent fill, with `background-clip: text`. axe-core asks about it ("background gradient"); this rule measures it on any background (#188).

   Text on a plain solid background in normal flow is left to axe, so findings are not duplicated. Content that is only symbols (an arrow link `→`, a check mark `✓`) is measured on any background, but against the 3:1 non-text bar and reported as [`visual/symbol-contrast`](symbol-contrast.md), not here. Text that isn't rendered (inside a closed `<details>`, under `content-visibility: hidden`, behind an open modal) is skipped.

   Candidates come from the page as people see it: the regular DOM, every open shadow root (web components) and every same-origin frame (`srcdoc`, `about:blank` or a page on the same origin). A host's or frame's own styles count for the text inside it: a frame under `opacity: 0`, or a background image on the element around a web component, is taken into account. Text in a frame is placed in the top page's coordinates and captured only where the frame shows it.

2. **Two screenshots** of the text's box at device scale 1: one as is, one with `color: transparent` on the element (transitions disabled). Pixels that differ are the glyph pixels; the second shot is the exact background under every one of them. The element is scrolled into view (inside any scrolling dialog or list too) and both shots are taken from the screen, so text in an open modal `<dialog>` or other fixed content is measured where people see it. Afterwards, the page and every dialog or list that scrolls inside itself are put back where they were.
   **Gradient text** has no one text color, so it is captured three times: with the element's own background removed (what is behind the text), with the glyphs filled magenta and no background (where the glyphs are, even where the gradient matches the page), and with the background painted over the element's whole box instead of only inside the glyphs (the color that fills each glyph pixel, without anti-aliased edges). Each glyph pixel's ratio is its fill against the background under it. The finding names the gradient (`fill`) and has `part: "gradient"`.

3. **Per-pixel contrast.** For each glyph pixel, the text color (with its alpha and the element's effective opacity) is composited over the background pixel under it, and the WCAG contrast ratio is computed. Using the background _under_ each glyph, rather than anti-aliased glyph edges, avoids underestimating contrast.

   The text color can be in any form the browser reports: `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` and `color()` in every CSS Color 4 space (`srgb`, `srgb-linear`, `display-p3`, `a98-rgb`, `prophoto-rgb`, `rec2020`, `xyz`, `xyz-d50`, `xyz-d65`). Chromium reports `color-mix()` and relative colors (`oklch(from var(--brand) ...)`) in one of these forms, and Tailwind CSS v4 writes its palette in `oklch`. Each is converted to sRGB with the CSS Color 4 formulas; a color outside the sRGB gamut is clipped per channel, which matches what Chromium paints on an sRGB screen. A color that still can't be read (a system color, for example) is skipped.

4. **Verdict.** If the median ratio fails the threshold, most of the text is hard to read: `violation`. If only the worst 10% fails (part of the text crosses a light area), `likely`. Fewer than 20 glyph pixels: no verdict.

**Text over a moving background (#188).** Video, a carousel or slideshow, an animated gradient or a canvas that repaints changes the pixels behind the text. One screenshot shows whichever frame it caught, so the verdict could change from one run to the next. Such text is measured in several frames instead:

1. **Which text.** A candidate's own text (not placeholders, generated text, gradient text or symbols) in the top document, whose box meets something that moves: a running animation (CSS animation, CSS transition or Web Animation) that lasts more than 8 seconds or forever, a playing `<video>`, a `<canvas>`, or an SVG with SMIL animations. At most 6 such candidates per page view, within a quarter of the time left when the contrast pass starts (at most 12 seconds). The others keep the single shot.
2. **Stepped frames.** Every running animation, playing video and SMIL animation on the page is paused. Animations that last longer than 8 seconds or forever are replayed from their own start; shorter ones are held at their end, the way a reader sees them once they settle. Each is then stepped to 8 fixed page times over 8 seconds (0, 0.9, 2.1, 3.2, 4.4, 5.7, 6.8 and 8 seconds, spaced unevenly so a regular animation can't hide in the gaps), videos are seeked to the same times, and the text is captured twice at each (as in step 2). The frames are the same on every run. Afterwards every animation, video and SMIL animation is put back at the time it was paused and plays on. This reuses the flash check's stepping ([`visual/flash-threshold`](flash-threshold.md)).
3. **Static after all.** When the background is the same in every frame (a canvas that doesn't repaint, a spinner next to the text), the text keeps the single shot, exactly as before.
4. **Sampled frames.** After the last frame, the first one is shown again. When the background differs from the first capture, something the engine can't step changed it (a script timer, a canvas drawn from `requestAnimationFrame`, a carousel driven by `setInterval`): those frames were sampled as they played, not stepped.
5. **Verdict.** Each frame is judged as one shot would be.
   - `violation`: the median fails in every one of the 8 frames, every frame's background was measured (at least 20 glyph pixels), the frames were stepped, and the text color is known.
   - `likely`: some frames fail, or every frame fails but the frames were sampled or one couldn't be measured. Which frame a reader sees depends on when they look.
   - Every frame passes: no finding. When every frame also covered all of the text, a verified pass is recorded, which settles axe's question for the element the same way a single shot does.

   The evidence has `frames`: the frame count, the window (`windowMs`), the mode (`stepped` or `sampled`), how many frames failed and were measured, the worst frame's time (`worstAtMs`) and each frame's median and 10th percentile (`ratios`). The median, 10th percentile and worst ratio at the top are the worst frame's, and so is the screenshot crop, taken while that frame is shown. The suggested color passes over every frame's background.

   **Reduced motion.** Scans run with `prefers-reduced-motion: reduce` emulated (the browser session's default). Content that honours it doesn't move during the scan, so it gets the single shot of what it shows then: what people who ask for reduced motion see. Content that keeps moving (as on many sites) is measured in frames. The moving version that people without the setting see is not measured yet when the page stops it for reduced motion.

Evidence (one shot): median, 10th percentile and worst ratio, the threshold, font size and weight, the text color as the browser reports it, and a screenshot crop. A text box larger than 1200 × 300 px, or larger than the screen or than the frame it is in, is measured on the part that fits, and such a measurement is never recorded as a verified pass.

Text in a shadow root or a frame is named the way engine-static names axe-core's targets there: the host's or frame's selector, then the selector inside it, joined with `>>>` (`#spring-promo >>> #promo-title`, `#promo-frame >>> #frame-title`). So a verified pass settles axe's question for the same text.

**Verified passes.** When the text passes and the screenshot covered all of it (and at least 20 glyph pixels were measured), the engine records a verified pass for SC 1.4.3 ([ADR 0003](../../adr/0003-engine-pass-records.md)). The runner then drops axe's `static/color-contrast` `needs-review` question for the same element and state ("background could not be determined"), and lists it under `resolved` in the report with these measurements.

**Fix guidance (#188).** A finding's fix names the nearest color with the same hue whose contrast ratio is at least the threshold behind 90% of the measured pixels: only lightness changes (in OkLab, so the step looks even), darker or lighter, whichever is the smaller change. It is computed against the real background pixels under the glyphs, so for text on a photo it is the color that works over that part of the photo. When no color of that hue works (a background with both light and dark areas behind the letters), the fix says so and asks for a backing or scrim instead. The fix also names the CSS rule that sets the color now, read from Chromium's DevTools protocol (`CSS.getMatchedStylesForNode`), with its file and line, whether the color is inherited from an ancestor's rule, and the custom property when the value is `var(--token)`. The evidence has the same as data: `suggestedColor`, `suggestedRatio` and `colorRule` (with `sheet`, the style sheet's URL and line). In a repo scan that runs the app, `cssSource` gives the file and line of that rule in your repo when it can be found (see [Repo scanning](../../repo-scanning.md#css-rules-the-stylesheet-line)). Gradient text gets a fix about its gradient colors instead.

**Which text is measured first (#188).** Text-heavy pages have more candidates than the default 40 (`visual.maxContrastCandidates`), and in page order the slots ran out in a table's first rows (34 of 53 questions stayed open on W3C BAD's ticket page). Candidates are now measured in this order:

1. one candidate of each color pair (the text color and the element that paints the background behind it), so forty cells in one style don't use every slot before a heading in another;
2. within that, text axe-core asks about first (this rule), then text no rules scanner measures ([`visual/placeholder-contrast`](placeholder-contrast.md), [`visual/generated-text-contrast`](generated-text-contrast.md), gradient text), then symbols ([`visual/symbol-contrast`](symbol-contrast.md));
3. then the repeats of each pair, in the same order.

Placeholders, generated text and symbols with exactly the same colors, size class and solid CSS background are measured once and the result stands for all of them, because their contrast is the same. Text on images, gradients and overlaps is always measured one by one.

The configured number is always measured (time budget permitting). Past it, the pass goes on to four times that number, in the same order, while it is inside the time for the candidate's kind, so the checks after it keep their time:

- text axe-core asks about (this rule's candidates): half the time left when the pass started. Each one left unmeasured leaves an axe question open, so it gets the most room (#574: with a quarter, the last of 83 candidates on W3C BAD's ticket page was measured in some runs and not in others, so its question came and went);
- placeholders, generated text, gradient text and symbols: a quarter of the time left when the pass started, at most 20 seconds.

When the time for one kind runs out, the pass skips that kind and goes on measuring the other. A candidate it doesn't reach keeps axe's question open and marks the page view with reason `cap` (below); it is never counted as a pass.

**Gaps are reported, not hidden.** Text the measurement can't handle is not passed silently. When the page shows outlined text (a transparent fill with no background clipped to the text), a fill painted over a background clipped to the text, or a text color the engine can't read, the page view is marked incomplete for this rule ([ADR 0026](../../adr/0026-run-analytics-v2.md), reason `incomplete`). When candidates are left after the cap and its extra time, it is marked with reason `cap`. Reports, diffs and retests then don't count findings missing there as fixed.

**Limits.** Text shadows are counted as part of the background under the glyphs (a dark halo improves the measured contrast, as it does for readers). Gradient text in `::before` or `::after` is not measured. Up to 40 candidates per page by default (`visual.maxContrastCandidates`) and up to four times that while time allows, in the order above, with shadow-root and frame content in its page-order place. Cross-origin frames and closed shadow roots are not reachable from the page and are not measured. Text in a frame on a plain solid background is not a candidate, and axe-core runs only in the top document, so no engine checks that text yet. A finding in a frame has no screenshot crop yet: the measurement is in the evidence data. Moving backgrounds: only the top document's animations, videos and SMIL animations are stepped; a carousel moved by a script timer or a canvas is sampled (at most `likely`), and one whose slides change only on a timer, with no running animation, video or canvas under the text when the pass starts, keeps the single shot. An animation on the text itself that changes its color or opacity is not followed frame by frame (the text's color and opacity are read once). Text is measured in the state the page is scanned in; the text of links and buttons in their hover and focus states is [`visual/hover-focus-text-contrast`](hover-focus-text-contrast.md).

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

**In a repo scan, the finding names the design token.** When the CSS rule that sets the color uses a custom property (`color: var(--color-text-muted)`) that the repo defines, the fix names that token with its file and line: "The text color #777777 comes from the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676." Change the token, and every element that uses it gets the fix. When the rule sets the color some other way, every token in the repo with the same color is listed (up to five), as a hint you check. The same data is in `evidence.data.designTokens`. See [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color).

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). The Understanding document notes that for text over images, the contrast is measured against the background around the letters.

## Examples

- Barrier: [`fixtures/site/visual/contrast-gradient-text.html`](../../../fixtures/site/visual/contrast-gradient-text.html) (gradient text from a pale gray to white on a white page), [`fixtures/site/visual/contrast-over-background.html`](../../../fixtures/site/visual/contrast-over-background.html) (white text on a pale local photo), [`fixtures/site/visual/contrast-over-image.html`](../../../fixtures/site/visual/contrast-over-image.html) (white text on a pale gradient), [`fixtures/site/visual/contrast-modern-color.html`](../../../fixtures/site/visual/contrast-modern-color.html) (a near-white `oklch` heading on a pale gradient), [`fixtures/site/visual/contrast-in-shadow-root.html`](../../../fixtures/site/visual/contrast-in-shadow-root.html) (inside a web component's shadow root), [`fixtures/site/visual/contrast-in-frame.html`](../../../fixtures/site/visual/contrast-in-frame.html) (inside a same-origin frame), [`fixtures/site/visual/contrast-moving-background.html`](../../../fixtures/site/visual/contrast-moving-background.html) (white text over a pale gradient that drifts forever: a `violation` in every frame), [`fixtures/site/visual/contrast-moving-carousel.html`](../../../fixtures/site/visual/contrast-moving-carousel.html) (white text over a slideshow with one pale slide: `likely`)
- Correct pattern: [`fixtures/site/visual/contrast-gradient-text-ok.html`](../../../fixtures/site/visual/contrast-gradient-text-ok.html) (dark gradient text, recorded as a pass), [`fixtures/site/visual/contrast-over-background-ok.html`](../../../fixtures/site/visual/contrast-over-background-ok.html), [`fixtures/site/visual/ok.html`](../../../fixtures/site/visual/ok.html) (white text on a dark gradient passes), [`fixtures/site/visual/contrast-modern-color-ok.html`](../../../fixtures/site/visual/contrast-modern-color-ok.html) (`oklch` and `color-mix()` text that passes), [`fixtures/site/visual/contrast-in-shadow-root-ok.html`](../../../fixtures/site/visual/contrast-in-shadow-root-ok.html), [`fixtures/site/visual/contrast-in-frame-ok.html`](../../../fixtures/site/visual/contrast-in-frame-ok.html), [`fixtures/site/visual/contrast-moving-background-ok.html`](../../../fixtures/site/visual/contrast-moving-background-ok.html) (the same drifting gradient behind a dark scrim: every frame passes)
