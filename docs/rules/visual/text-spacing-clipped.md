---
id: visual/text-spacing-clipped
title: Text clipped under text-spacing overrides
engine: engine-visual
wcag: [1.4.12]
tier: violation
---

# Text clipped under text-spacing overrides

**Rule:** `visual/text-spacing-clipped` · **WCAG:** 1.4.12 · **Tier:** `violation` (cut off mid-line) / `needs-review` (clean truncation) / `likely` (overlap, and text found only by the wider coverage below) · **Engine:** `engine-visual`

## What it catches

Some people apply their own text spacing with a user stylesheet or browser extension. SC 1.4.12 requires that nothing is lost when they set:

- line height to 1.5 times the font size,
- spacing after paragraphs to 2 times the font size,
- letter spacing to 0.12 times the font size,
- word spacing to 0.16 times the font size.

This rule catches text that gets cut off or runs into other text with those settings:

- Text cut off mid-line by a box with a fixed size and `overflow: hidden` (or `clip`) is a `violation` (failure F104).
- Text shortened at a clean edge is `needs-review`: one `nowrap` line that ends in an ellipsis, or a box one line tall that still shows that whole line. It loses content only when the full text isn't available another way (a link, the same text elsewhere, a control that expands it), so the finding asks that question. Text resize (`visual/text-resize-clipped`) and reflow (`visual/reflow-clipped`) make the same call, with the same shared code. A one-line box whose line grows taller than the box cuts through the letters, which is not a clean edge, so it stays a `violation`.
- Text that overlaps another element's text or a control after the override, but not before, is `likely` (overlap can sometimes leave the text readable).
- Text found only by the wider coverage below (paragraph spacing on `<div>` and `<li>` blocks, and text drawn by `::before`/`::after`) is `likely` when it is cut off mid-line, and `needs-review` when it is shortened at a clean edge. It is never a `violation`, because it goes beyond what the bookmarklet does exactly.

## Who it affects

People with dyslexia, low vision or cognitive disabilities who read better with more space between lines, words and letters.

## How it's measured

The engine injects the same overrides as the W3C-referenced text spacing bookmarklet:

```css
*,
*::before,
*::after {
  line-height: 1.5 !important;
  letter-spacing: 0.12em !important;
  word-spacing: 0.16em !important;
}
p {
  margin-bottom: 2em !important;
}
```

It goes further than the bookmarklet in two ways, so the layout shows what a person's own style sheet would do:

- **Shadow roots and frames.** A document's style sheet doesn't reach into a web component's shadow root, and a frame has its own document, so the same style is added to every open shadow root (as an adopted style sheet) and every same-origin frame. Clipping boxes and text lines are measured there too.
- **Inline `!important`.** A style attribute such as `style="line-height: 1.2 !important"` beats any style sheet, the bookmarklet's included. The engine sets the WCAG values as inline `!important` styles on those elements, and puts each style attribute back exactly as it was afterwards. The tight value itself is reported by [`visual/text-spacing-inline-important`](text-spacing-inline-important.md).

It compares every clipping element (`overflow: hidden | clip` with visible text) before and after. An element that hides more than 2px more content than before is reported, including one that didn't clip at all before (it was on screen with its text, and only cuts it off with the spacing). It also compares the line boxes of every text element and control. Everything it injected is removed afterwards.

**Wider coverage.** Two more passes measure text the bookmarklet doesn't reach exactly. Their findings carry `evidence.data.coverage`:

- **Paragraph spacing on blocks that work as paragraphs** (`paragraph-spacing`). The bookmarklet gives only `<p>` its 2em paragraph spacing, but many pages build paragraphs from `<div>` or `<li>`. After the main measurement, the engine gives the same `margin-bottom: 2em` (as an inline `!important` style) to `<div>` and `<li>` elements that look like paragraphs: a block in a block layout (not a flex or grid item) with only inline content, whose own text takes two or more lines, with at least one sibling of the same tag that qualifies too, outside navigation, menus, list boxes, tab lists, trees, grids, tables, code, controls and editable regions, and with a bottom margin below 2em now. It then measures the layout again and compares it with the layout under the bookmarklet's spacing, so only what the extra paragraph spacing changes is reported. Each style attribute it changed is put back exactly.
- **Text drawn by `::before` and `::after`** (`generated-text`). The main pass looks for clipping boxes that hold text in the HTML. A box whose only text is CSS generated content (a label from `content: attr(data-label)`, say) is measured too, before and after the spacing. When it hides more with the spacing, it is measured again with its generated text turned off (`content: none` on the box and everything inside it). The finding is kept only when that undoes the extra hidden content: the text the spacing pushed out of view was the generated text. This pass covers the top document and same-origin frames, not shadow roots.

Before the passes were added, a prototype of both was run over every fixture page, the external benchmark pages (GOV.UK, W3C BAD, W3C ACT) and the built docs site: the only new clipping was on the two seeded pages.

**Evidence.** For text cut off mid-line, the finding names the declarations that fix the box's size and hide the rest (`height`, `max-height`, `white-space: nowrap` or a fixed `width`, and the `overflow`), with the rule's selector and the style sheet and line it comes from, read from the browser's cascade (CDP `CSS.getMatchedStylesForNode`). The fix is written for those declarations. With screenshots on, clipping and overlap findings carry a crop with the spacing (`evidence.screenshot`) and one without it (`evidence.data.beforeScreenshot`).

**Limits.** Text in `::before`/`::after` content is measured only in clipping boxes that hold no text in the HTML (a box that also holds HTML text is measured as a whole by the main pass), and it isn't checked for overlap. Canvas and images of text aren't measured. Paragraph spacing beyond `<p>` covers only the `<div>` and `<li>` blocks described above, and the findings from the wider coverage get no "before" crop. Closed shadow roots and cross-origin frames can't be reached. A style sheet rule that sets spacing with `!important` and a more specific selector than `*` still wins over the bookmarklet's style, as it would for a person using it.

## How to fix

Don't give text containers a fixed height (or a fixed width with `white-space: nowrap`) combined with `overflow: hidden`. Let them grow: `min-height` instead of `height` ([C36](https://www.w3.org/WAI/WCAG22/Techniques/css/C36)), and leave room for wider letters and words or let the text wrap ([C35](https://www.w3.org/WAI/WCAG22/Techniques/css/C35)):

```css
/* Before */
.note {
  height: 1.2em;
  line-height: 1.1;
  overflow: hidden;
}
/* After */
.note {
  min-height: 1.2em;
  line-height: 1.1;
}
```

If text is shortened on purpose (an ellipsis on a long name), make the full text available another way: a link to the full item, a tooltip that works with the keyboard too, or the full text elsewhere on the page.

## WCAG

[SC 1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) (AA). Failure [F104](https://www.w3.org/WAI/WCAG22/Techniques/failures/F104).

## Examples

- Barrier: [`fixtures/site/visual/text-spacing-clipped.html`](../../../fixtures/site/visual/text-spacing-clipped.html), [`fixtures/site/visual/text-spacing.html`](../../../fixtures/site/visual/text-spacing.html), [`fixtures/site/visual/text-spacing-clipped-inline.html`](../../../fixtures/site/visual/text-spacing-clipped-inline.html) (inline `!important` line height), [`fixtures/site/visual/text-spacing-clipped-shadow.html`](../../../fixtures/site/visual/text-spacing-clipped-shadow.html) (shadow root)
- Wider coverage (`likely`): [`fixtures/site/visual/text-spacing-paragraph-blocks.html`](../../../fixtures/site/visual/text-spacing-paragraph-blocks.html) (paragraphs built from `<div>`), [`fixtures/site/visual/text-spacing-generated-text.html`](../../../fixtures/site/visual/text-spacing-generated-text.html) (a label drawn by `::before`)
- Clean truncation (`needs-review`): [`fixtures/site/visual/text-spacing-truncated.html`](../../../fixtures/site/visual/text-spacing-truncated.html)
- Correct pattern: [`fixtures/site/visual/text-spacing-clipped-ok.html`](../../../fixtures/site/visual/text-spacing-clipped-ok.html), [`fixtures/site/visual/text-spacing-clipped-shadow-ok.html`](../../../fixtures/site/visual/text-spacing-clipped-shadow-ok.html), [`fixtures/site/visual/text-spacing-wider-ok.html`](../../../fixtures/site/visual/text-spacing-wider-ok.html)
