---
axe: avoid-inline-spacing
title: Text spacing locked in a style attribute
wcag: [1.4.12]
---

# Text spacing locked in a style attribute

**Rule:** `static/avoid-inline-spacing` · **WCAG:** 1.4.12 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `avoid-inline-spacing`)

## What it catches

An element whose `style` attribute sets `letter-spacing`, `word-spacing` or `line-height` with `!important`, at a value smaller than the spacing people must be able to switch to:

| Property         | Smallest value axe accepts with `!important` | Checked on               |
| ---------------- | -------------------------------------------- | ------------------------ |
| `letter-spacing` | 0.12 times the font size (`0.12em`)          | any text                 |
| `word-spacing`   | 0.16 times the font size (`0.16em`)          | any text                 |
| `line-height`    | 1.5 times the font size                      | text that wraps in lines |

People who need more space between letters, words or lines to read comfortably use a browser extension or bookmarklet that adds its own style sheet with `!important` rules. A style attribute with `!important` beats every style sheet, so on that element their spacing never applies.

The usual causes are a CMS or rich-text editor that writes inline styles, an email-style template pasted into a page, and a component that sets spacing through a `style` prop with `!important` to win a specificity fight.

What axe leaves alone:

- spacing set in a style sheet or a `<style>` block, even with `!important`: user style sheets can still override it;
- inline spacing without `!important`;
- inline `!important` values at or above the minimums in the table, which leave enough room already;
- a `line-height` on text that fits on one line.

axe asks a person (`needs-review`) when it can't turn the value into a number to compare.

Clear A11Y's [`visual/text-spacing-inline-important`](../visual/text-spacing-inline-important.md) checks the same style attributes in the rendered page. When both report the same element, the runner shows it **once**, under `static/avoid-inline-spacing` with its `violation` tier, and keeps the visual layer's measured values in the evidence (`evidence.data.alsoReportedBy` lists `visual/text-spacing-inline-important`). Whether text is cut off or overlaps once the spacing is widened is a separate check: [`visual/text-spacing-clipped`](../visual/text-spacing-clipped.md).

## Who it affects

People with dyslexia or low vision, and others who find tightly packed text hard to read. They widen the spacing to follow lines and tell words apart. On text where the page locks the spacing, the tool they rely on does nothing, so that text stays hard or impossible for them to read.

## How to fix

Move the spacing into a style sheet, or drop the `!important`. If the value must stay inline and must win, use at least the minimum in the table.

```html
<!-- Before: the inline !important beats the reader's own style sheet -->
<p style="letter-spacing: 0.02em !important; line-height: 1.2 !important">
  We are open every day from nine in the morning until six in the evening.
</p>

<!-- After: the spacing lives in a class, so a user style sheet can widen it -->
<p class="notice">We are open every day from nine in the morning until six in the evening.</p>
```

**React:** a `style` object can't set `!important` at all, so spacing set through `style={{ letterSpacing: '0.02em' }}` is fine. The barrier comes from code that writes the attribute as a string, for example `el.style.setProperty('line-height', '1.2', 'important')` or `dangerouslySetInnerHTML` with CMS markup. Fix the CMS output or the script. **Vue:** the same applies to `:style` bindings; look for `!important` in `style` strings in templates and CMS content.

## Correct pattern

The spacing for notices is in the style sheet. A style attribute that sets spacing without `!important`, and one whose `!important` value is above the minimum, are both fine.

```css
.notice {
  letter-spacing: 0.02em;
  line-height: 1.4;
}
```

```html
<p class="notice">We are open every day from nine in the morning until six in the evening.</p>
<p style="word-spacing: 0.05em">Returns are free within sixty days of delivery.</p>
<p style="line-height: 1.6 !important">
  Orders placed before noon can be picked up at the front desk the same afternoon.
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/store-notices --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/avoid-inline-spacing` no longer fires on that element. To check the text also holds up with wider spacing, run the visual layer too (`--engines static,visual`).

## Examples

- Barrier: [`fixtures/site/visual/text-spacing-inline-important.html`](../../../fixtures/site/visual/text-spacing-inline-important.html) (letter spacing, word spacing and line height each locked below the minimum with an inline `!important`; axe and the visual layer both report them)
- Correct pattern: [`fixtures/site/static/avoid-inline-spacing-ok.html`](../../../fixtures/site/static/avoid-inline-spacing-ok.html) (the code above)

## Further reading

- [axe-core rule `avoid-inline-spacing` on Deque University](https://dequeuniversity.com/rules/axe/4.14/avoid-inline-spacing)
- [Understanding SC 1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) (W3C)
- W3C ACT rules [24afc2](https://www.w3.org/WAI/standards-guidelines/act/rules/24afc2/) (letter spacing), [9e45ec](https://www.w3.org/WAI/standards-guidelines/act/rules/9e45ec/) (word spacing) and [78fd32](https://www.w3.org/WAI/standards-guidelines/act/rules/78fd32/) (line height)
