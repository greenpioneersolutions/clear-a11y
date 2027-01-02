---
id: visual/generated-text-contrast
title: Low contrast text added with CSS ::before or ::after
engine: engine-visual
wcag: [1.4.3]
tier: violation
---

# Low contrast text added with CSS ::before or ::after

**Rule:** `visual/generated-text-contrast` · **WCAG:** 1.4.3 · **Tier:** `violation` (median fails) / `likely` (part fails) · **Engine:** `engine-visual`

## What it catches

Words drawn by a CSS `::before` or `::after` rule whose real pixels have a contrast ratio under 4.5:1 against what is behind them (3:1 for large text). For example:

```css
[data-badge]::after {
  content: ' ' attr(data-badge); /* "New" */
  color: #c4c4c4; /* about 1.7:1 on white */
}
.card::before {
  content: attr(data-tag); /* "Sale" */
  color: #fff;
  background: #f4c430; /* about 1.7:1 */
}
```

Rules scanners like axe-core compute contrast for the element's own text only, so generated text is never checked. Sighted readers see it like any other text.

## Who it affects

People with low vision, older readers, and anyone reading in bright light. Badges, tags and notes added with CSS are often small and light, which makes them the first text to disappear.

## How it's measured

1. **Candidates.** Each drawn element's `::before` and `::after` whose `content` puts words on the page: quoted strings and `attr()` values with at least one letter or digit, up to the `/` that starts alternative text. Content without words is not text for SC 1.4.3 and is left out: separators, stars, arrows, a required star, icon font glyphs and counters (`counter()` isn't read yet). Pseudo-elements that are hidden, transparent, faded to opacity 0 or filled with a gradient are skipped.
2. **Where it is drawn.** Generated content in the element's flow is drawn inside the element's box, so that box is captured. An absolutely positioned pseudo-element is captured at its own box when the element is its containing block and the computed style gives its place exactly; otherwise it is skipped.
3. **Two screenshots**: one as it is, one with only that pseudo-element's text transparent. The pixels that differ are its glyphs; the second shot is the exact background under each of them (the pseudo-element's own background included). When the text sits on a box that paints its own opaque background color with no image (a numbered badge over a screenshot: the pseudo-element's own background, or the element's for text in its flow), only the differing pixels whose background is that color are kept. The box's anti-aliased edge over an image can render a level apart between the two shots, and those pixels are not text.
4. **Per-pixel contrast and verdict**, as for [`visual/contrast-over-background`](contrast-over-background.md): the pseudo-element's computed color, with its opacity and the element's, composited over each background pixel. The median under the threshold: `violation`. Only the worst 10% under it: `likely`, except for a label of one or two characters (a step number, a count), whose worst pixels are mostly anti-aliased edges: it is judged by its median only. Fewer than 20 glyph pixels: no verdict.

Generated text with the same color, opacity and size class, drawn in flow on the same solid background set in CSS, has the same contrast, so one is measured for all of them. Each gets its own finding when they fail, with `sameColorsAs` in the evidence.

Evidence: median, 10th percentile and worst ratio, the threshold, the color, font size and weight, `part: "before"` or `"after"`, a suggested color, the CSS rule that sets the color (`colorRule`), and a screenshot crop of the element.

**Fix guidance.** The fix names the nearest color with the same hue whose contrast ratio is at least the threshold behind 90% of the measured pixels, and the rule that sets the color now, read from Chromium's DevTools protocol (`CSS.getMatchedStylesForNode`): for example `` `[data-badge]::after { color: #c4c4c4 }` in site.css line 16 ``. When the color comes from a custom property (`var(--muted)`), the fix names the property too.

**Limits.** No pass is recorded for generated text, because axe-core asks nothing about it and a pass on the element must not settle a question about its own text. The finding's target is the element the pseudo-element belongs to.

## How to fix

Give the `::before` or `::after` rule a text color with a contrast ratio of at least 4.5:1 (3:1 for large text) against what is behind it, and remove any `opacity` that fades it:

```css
[data-badge]::after {
  content: ' ' attr(data-badge);
  color: #595959; /* 7:1 on white */
}
.card::before {
  content: attr(data-tag);
  color: #fff;
  background: #1a5fb4; /* 6.4:1 */
}
```

Text that carries meaning is better in the HTML itself, where every user and tool gets it (see [`at/css-generated-content`](../at/css-generated-content.md)).

In a repo scan, when the text color comes from a design token in the repo (a CSS custom property, a Sass variable or a W3C Design Tokens JSON token), the fix names the token and its file and line, so you can change it once for every element that uses it (`evidence.data.designTokens`; see [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color)).

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). Text needs a contrast ratio of at least 4.5:1, or 3:1 when it is large, however it is put on the page.

## Examples

- Barrier: [`fixtures/site/visual/generated-text-contrast.html`](../../../fixtures/site/visual/generated-text-contrast.html) (a light gray "New" label drawn by `::after`, and a white "Sale" tag on yellow drawn by an absolutely positioned `::before`)
- Correct pattern: [`fixtures/site/visual/generated-text-contrast-ok.html`](../../../fixtures/site/visual/generated-text-contrast-ok.html) (readable labels and tags, step numbers from a counter, and a required star)
- Correct pattern: [`fixtures/site/visual/generated-text-badge-ok.html`](../../../fixtures/site/visual/generated-text-badge-ok.html) (numbered badges drawn by `::before` on their own color over a pale photo, as in a focus-path diagram)
