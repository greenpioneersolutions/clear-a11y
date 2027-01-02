---
id: visual/symbol-contrast
title: Low contrast symbol used as an icon
engine: engine-visual
wcag: [1.4.11]
tier: likely
---

# Low contrast symbol used as an icon

**Rule:** `visual/symbol-contrast` · **WCAG:** 1.4.11 · **Tier:** `likely` (the symbol is all its link, button or cell shows) / `needs-review` (other content is next to it, or only part fails) · **Engine:** `engine-visual`

## What it catches

An element that shows only symbols, such as an arrow link (`→`), a check mark (`✓`), a close cross (`×`) or rating stars (`★★★★☆`), where the real pixels of the symbol reach less than 3:1 against what is behind them. A common case: a light gray arrow (`#c4c4c4`, about 1.7:1) as the only content of a "next" link.

It also measures one letter used as an icon: a close button that shows only "X" and is named "Close" with `aria-label`. The letter stands in for the name, so it doesn't express anything in human language either.

## Why 3:1 and not 4.5:1

WCAG defines text as characters "expressing something in human language". The Understanding documents for [SC 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [SC 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) both say that text characters used as symbols, for their visual appearance rather than to express something in human language, fall under the definition of non-text content. Their example is a close button "X" and a ">" arrow: "they count as non-text characters/symbols". So SC 1.4.3 doesn't apply to them, and SC 1.4.11 asks for 3:1 when the symbol is needed to understand the content or use the control.

The W3C ACT rule [afw4f7 "Text has minimum contrast"](https://www.w3.org/WAI/standards-guidelines/act/rules/afw4f7/proposed/) makes the same exception for text that "does not express anything in human language". Its Passed Example 7 is a close button showing "X" in `#666` on `#000` (3.66:1) with `aria-label="Close"`: it passes the text rule regardless of its contrast, and the example points to SC 1.4.11 instead.

axe-core leaves these elements open ("Element content contains only non-text characters", or for one letter "Element content is too short to determine if it is actual text content"), and `static/color-contrast` asks a `needs-review` question for each. This rule settles that question with a measurement: a symbol that reaches 3:1 drops the question, and a symbol under 3:1 is reported once, as this rule's finding, with axe's question folded in (`evidence.data.alsoReportedBy`, [ADR 0005](../../adr/0005-overlapping-rules.md)).

## Who it affects

People with low vision, and anyone on a dim or glare-affected screen. If they can't see the arrow, they don't find the link; if they can't see the check mark, a table column loses its meaning.

## How it's measured

1. **Candidates.** Elements whose own text is up to 8 characters with no letter and no digit in any script, and one letter used as an icon: the letter (not a digit) is all a link, button or `summary` shows, and the control's name set with `aria-labelledby` or `aria-label` doesn't contain that letter as a word. A close "X" named "Close" is measured; a page link "2" named "Page 2", an "A" named "Option A" and an "X" with no `aria-label` stay text for [`static/color-contrast`](../static/color-contrast.md) and its 4.5:1. Color emoji are left out: they are painted in their own colors, not the CSS color. Symbol-only content is a candidate on any background, including a plain solid one. It is measured after text on images, gradients and overlaps and after placeholders and generated text (see the order in [`visual/contrast-over-background`](contrast-over-background.md#how-its-measured)). Symbols with the same color, opacity and solid CSS background, and the same "alone" answer, are measured once and the result stands for each of them (`sameColorsAs` in the evidence), so a page with fifty identical arrow links costs one capture.
2. **Two screenshots**, shown and with `color: transparent`, exactly as for [`visual/contrast-over-background`](contrast-over-background.md). Each glyph pixel's color (with alpha and effective opacity) is composited over the real pixel behind it and compared.
3. **Verdict.**
   - The 10th percentile reaches 3:1: a verified pass for SC 1.4.3 and 1.4.11 is recorded ([ADR 0003](../../adr/0003-engine-pass-records.md)) when the screenshot covered the whole symbol and at least 20 glyph pixels were measured. The runner then drops axe's `static/color-contrast` question for the same element.
   - The median is under 3:1 and the symbol is the only visible content of its link, button, table cell, list item or parent (visually hidden text doesn't count): `likely`. A letter used as an icon is always the only content of its control, so it is `likely` too, with `iconLetter: true` in the evidence.
   - Under 3:1 with other visible content next to it, or only part of the symbol under 3:1 over a busy background: `needs-review`, with the question whether the symbol is needed to understand the content.
   - Punctuation and separators only (`|`, `·`, `…`, `»`): never reported, because they are mostly decoration between links; when they pass, the pass is recorded.

It is never `violation`, because SC 1.4.11 exempts symbols that are not needed to understand the content (pure decoration), which pixels can't judge.

Evidence: median, 10th percentile and worst ratio, the 3:1 threshold, the symbol's color, its background kind (`solid`, `background-image`, `overlap`, `obscured`), whether it is alone, and a screenshot crop. The fix names the nearest color with the same hue that reaches 3:1 and the CSS rule that sets the color now, as described for [`visual/contrast-over-background`](contrast-over-background.md).

**Limits.** Symbols drawn with `::before` or `::after`, icon fonts that use letters as ligatures (`<span class="material-icons">close</span>` reads as text), SVG icons and images are not measured here. Icon-only buttons are also measured by [`visual/non-text-contrast`](non-text-contrast.md).

## How to fix

Give the symbol a color with at least 3:1 against its background, or add visible text next to it.

```css
/* Before: about 1.7:1 on white */
.next-link {
  color: #c4c4c4;
}
/* After: 7:1 */
.next-link {
  color: #595959;
}
```

```html
<!-- The symbol keeps its accessible name; the color is the fix. -->
<a class="next-link" href="/offers?page=2" aria-label="Next page">→</a>
```

In a repo scan, when the symbol color comes from a design token in the repo (a CSS custom property, a Sass variable or a W3C Design Tokens JSON token), the fix names the token and its file and line, so you can change it once for every element that uses it (`evidence.data.designTokens`; see [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color)).

## WCAG

- [SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA): graphical objects needed to understand the content have at least 3:1 contrast against adjacent colors. Its "symbolic or graphical text characters" section covers symbols written as characters.
- [SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA) doesn't apply to them: its Understanding document lists the same close "X" and ">" arrow as non-text characters.

## Examples

- Barrier: [`fixtures/site/visual/symbol-contrast.html`](../../../fixtures/site/visual/symbol-contrast.html) (a light gray arrow as a link's only content, and a light gray close "X" named "Close notice", about 2.2:1)
- Correct pattern: [`fixtures/site/visual/symbol-contrast-ok.html`](../../../fixtures/site/visual/symbol-contrast-ok.html) (an arrow at 7:1, a check mark at 4.5:1, stars at 3.4:1 and ACT afw4f7's close "X" at 3.66:1, all recorded as passes)
