---
id: visual/placeholder-contrast
title: Low contrast placeholder text
engine: engine-visual
wcag: [1.4.3]
tier: violation
---

# Low contrast placeholder text

**Rule:** `visual/placeholder-contrast` · **WCAG:** 1.4.3 · **Tier:** `violation` (median fails) / `likely` (part fails) · **Engine:** `engine-visual`

## What it catches

A form field's placeholder text, the hint shown while the field is empty, whose real pixels have a contrast ratio under 4.5:1 against the field behind them (3:1 for large text). Two common causes:

- a light gray `::placeholder` color, such as `#b5b5b5` on white (about 2:1);
- the text color faded with `opacity`, as Pagefind's search field does by default (`opacity: 0.2`, about 1.5:1).

Rules scanners like axe-core don't check placeholders at all. A placeholder is text, so SC 1.4.3 applies to it while it is shown.

## Who it affects

People with low vision, older readers, and anyone on a phone in sunlight. A placeholder often carries an example or the expected format ("name@example.com", "DD/MM/YYYY"); a faint one is lost before anyone types.

## How it's measured

1. **Candidates.** Every `<input>` and `<textarea>` that shows a non-empty `placeholder` right now (`:placeholder-shown`), is drawn, and isn't disabled. A disabled field is an inactive component, which SC 1.4.3 exempts. Fields in open shadow roots and same-origin frames count too.
2. **Two screenshots** of the field's content box: one as it is, one with only the placeholder made transparent (`::placeholder { color: transparent }` on that field). The pixels that differ are the placeholder's glyphs; the second shot is the exact background under each of them.
3. **Per-pixel contrast.** The placeholder color the browser computes for `::placeholder`, with its `opacity` and the field's effective opacity, is composited over each background pixel, and the WCAG contrast ratio is computed, as for [`visual/contrast-over-background`](contrast-over-background.md).
4. **Verdict.** The median under the threshold: `violation`. Only the worst 10% under it (part of the placeholder over a busy background): `likely`. Fewer than 20 glyph pixels: no verdict.

Fields with the same placeholder color and opacity, the same size class, and the same solid background set in CSS (no image, filter or blending on the way) have the same contrast, so one is measured for all of them. Each gets its own finding when they fail, with `sameColorsAs` in the evidence naming the field that was measured.

Evidence: median, 10th percentile and worst ratio, the threshold, the placeholder color, font size and weight, `part: "placeholder"`, a suggested color, and a screenshot crop.

**Fix guidance.** The finding's fix names the nearest color with the same hue whose contrast ratio is at least the threshold behind 90% of the measured pixels (only lightness changes, in OkLab). When the placeholder is faded so far that no color works, it says to remove the opacity, and names the color that works once it is gone.

**Limits.** No pass is recorded for a placeholder: axe-core asks nothing about it, and a pass on the field must not settle a question about the field's own text. The CSS rule that sets the placeholder color is not named yet (Chromium's DevTools protocol doesn't list `::placeholder` rules for the field). The placeholder is measured only in the state the page is scanned in; a field that already has a value shows none.

## How to fix

Give the placeholder a color with a contrast ratio of at least 4.5:1 against the field, at full opacity:

```css
/* Before: about 2:1, and faded further */
input::placeholder {
  color: #b5b5b5;
  opacity: 0.6;
}
/* After: 7:1 on a white field */
input::placeholder {
  color: #595959;
  opacity: 1;
}
```

Keep instructions in a visible label or hint as well: a placeholder disappears as soon as people type, so it can't be the only place a format is explained (see [`at/placeholder-only-label`](../at/placeholder-only-label.md)).

In a repo scan, when the placeholder color comes from a design token in the repo (a CSS custom property, a Sass variable or a W3C Design Tokens JSON token), the fix names the token and its file and line, so you can change it once for every element that uses it (`evidence.data.designTokens`; see [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color)).

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). Text needs a contrast ratio of at least 4.5:1, or 3:1 when it is large; text in inactive components is exempt.

## Examples

- Barrier: [`fixtures/site/visual/placeholder-contrast.html`](../../../fixtures/site/visual/placeholder-contrast.html) (a light gray placeholder, and one faded to 20% opacity)
- Correct pattern: [`fixtures/site/visual/placeholder-contrast-ok.html`](../../../fixtures/site/visual/placeholder-contrast-ok.html) (placeholders at 7:1 and on a dark field, three fields that share one style, and the browser's default placeholder color)
