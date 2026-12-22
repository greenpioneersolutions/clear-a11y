---
id: visual/text-spacing-inline-important
title: Tight text spacing locked with an inline !important
engine: engine-visual
wcag: [1.4.12]
tier: likely
---

# Tight text spacing locked with an inline !important

**Rule:** `visual/text-spacing-inline-important` · **WCAG:** 1.4.12 · **Tier:** `likely` · **Engine:** `engine-visual`

## What it catches

An element's `style` attribute sets `letter-spacing`, `word-spacing` or `line-height` below the WCAG 1.4.12 minimum and marks it `!important`:

```html
<p style="line-height: 20px !important">...</p>
<!-- 20px text: needs 30px -->
<p style="letter-spacing: 0.05em !important">...</p>
<!-- needs 0.12em -->
<p style="word-spacing: 1px !important">...</p>
<!-- needs 0.16em -->
```

People who need more spacing use a text-spacing bookmarklet or browser extension, which adds its own `!important` style sheet. An inline `!important` value beats any style sheet, so on that text their spacing never applies.

It follows the W3C ACT rules [24afc2](https://www.w3.org/WAI/standards-guidelines/act/rules/24afc2/) (letter spacing), [9e45ec](https://www.w3.org/WAI/standards-guidelines/act/rules/9e45ec/) (word spacing) and [78fd32](https://www.w3.org/WAI/standards-guidelines/act/rules/78fd32/) (line height):

- Only elements with visible text of their own are checked. A wrapper whose tight value reaches no text (its children set their own spacing) is fine.
- The used value is compared with the element's own font size: at least 0.12 times for letter spacing, 0.16 times for word spacing, 1.5 times for line height. `normal` letter and word spacing count as 0; a `normal` line height is measured as the distance between the element's lines.
- Line height only counts when the text wraps onto more than one line.

## Why `likely` and not `violation`

The criterion asks that no content or function is lost when people change the spacing, not that the page sets any particular spacing. A spacing value locked inline is a strong sign they can't, but not certain proof: a user style sheet marked `!important` (as opposed to a bookmarklet or extension) does override inline `!important` author styles, and the page may offer its own spacing control (the ACT rules assume there is none). The [Understanding document](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) puts the burden on what people can do, so a person confirms it.

axe-core's `avoid-inline-spacing` (in `engine-static`) checks the same style attributes for letter and word spacing; this rule also measures a line height set in px or `%`, and `normal` values, which axe can pass. When both flag the same element in the same page state and viewport, the runner reports it **once** ([ADR 0005](../../adr/0005-overlapping-rules.md)): axe's `static/avoid-inline-spacing` is kept (it is a `violation`), this rule's measured values are merged into its `evidence.data`, and `evidence.data.alsoReportedBy` lists `visual/text-spacing-inline-important`.

## Who it affects

People with dyslexia, low vision or cognitive disabilities who read better with more space between lines, words and letters.

## How to fix

Remove `!important` from spacing in style attributes, or use values that meet the minimums. Better still, move spacing into a style sheet:

```html
<!-- Before -->
<p style="line-height: 20px !important">Orders placed before noon...</p>
<!-- After -->
<p class="notice">Orders placed before noon...</p>
```

```css
.notice {
  line-height: 1.5;
}
```

## WCAG

[SC 1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) (AA).

## Examples

- Barrier: [`fixtures/site/visual/text-spacing-inline-important.html`](../../../fixtures/site/visual/text-spacing-inline-important.html)
- Correct pattern: [`fixtures/site/visual/text-spacing-inline-important-ok.html`](../../../fixtures/site/visual/text-spacing-inline-important-ok.html)
