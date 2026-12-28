---
id: visual/link-color-only
title: Link differs from the text around it only by color
engine: engine-visual
wcag: [1.4.1]
tier: violation
---

# Link differs from the text around it only by color

**Rule:** `visual/link-color-only` · **WCAG:** 1.4.1 · **Tier:** `violation` · **Engine:** `engine-visual`

## What it catches

A link inside text whose underline was removed and that has nothing else to set it apart: no border, no bold or italic, no icon. Only its color shows that it is a link. A common case is `a { text-decoration: none; color: #1f5f9e; }` in a paragraph of `#1a1a1a` text: the two colors are only 2.6:1 apart.

It also asks a person about links that are harder to judge:

- a link on its own line inside a block of text lines (an address, a short list built with `<br>`), set apart by color alone;
- a link that looks exactly like the text around it (same color, no underline);
- a link whose color is at least 3:1 against the text, but that shows no underline or other cue when it is hovered or focused.

## Who it affects

People who can't tell some colors apart (about 1 in 12 men and 1 in 200 women), people with low vision, and anyone reading on a dim screen or in bright light. If the only difference is a hue they can't see, the link looks like ordinary text and they never find it.

## How it's measured

For each link that is laid out inline (links inside SVG are skipped), the engine finds the text around it in the same block (text that isn't part of another link or control). It compares the link's computed style with two references: the block's own text style, and the style that most of the text around the link has (so a bold label such as "Note:" at the start of a line is not taken as the body text). A border, shadow or background on the block itself is drawn around the box, not on the letters, so it is not compared. Links under the pointer are skipped, so a hover style is never read as the resting one.

1. **A cue other than color passes:** against both references, an underline, overline or line-through the text doesn't have, a visible border or outline, a weight at least 300 heavier or lighter (normal against bold), a different font style, or a visible image or icon in the link (including one drawn with `::before` or `::after`; hidden ones don't count). The engine records the pass ([ADR 0003](../../adr/0003-engine-pass-records.md)). If axe-core left an open `link-in-text-block` question on that link, the pass settles it.
2. **Some differences are less certain:** a smaller weight step (semibold against normal), a different font family or size, letter case, a shadow, a background color or a background image, or a strong cue against only one of the two references. These aren't reported, and they aren't recorded as a pass either.
3. **Color alone:** the engine computes the contrast between the link color and the text color (WCAG relative luminance, as for text contrast).
   - Under 3:1 against both references, and the link sits in a sentence (it shares a line with text that is longer than the link's own text, as axe-core requires): `violation` ([F73](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73)). This holds when an underline appears on hover or focus too: people have to find the link before they can point at it or tab to it, and G183 accepts a cue that shows only on hover and focus only when the color is at least 3:1 against the text. Hover and focus aren't measured for these links.
   - Under 3:1, and the link is on a line of its own or next to only a word or two (a byline such as "By Jane Doe"): `needs-review`. Its position may be enough to set it apart.
   - Practically the same color (under 1.1:1): `needs-review`. Nothing shows that it is a link. Whether that fails 1.4.1 or is a different problem is for a person to decide.
   - 3:1 or more: [G183](https://www.w3.org/WAI/WCAG22/Techniques/general/G183) also asks for a cue other than color on hover and on focus. The engine moves the pointer out of the way, focuses the link by script and reads its style after a short wait (the browser's own focus ring counts), then moves the pointer onto the link's first line and reads it again. If both states add an underline, border, outline, shadow, weight or style change, or a background color or image, the link passes. If either doesn't, the result is `needs-review`. If one state can't be measured (a link that takes no focus or blurs itself, or one the pointer can't reach because something is on top of it), the other decides: no cue there is `needs-review`; otherwise nothing is reported. Up to 15 links per page are checked this way.
   - Colors that can't be compared from computed styles (a translucent color, or `opacity`, a `filter` or a blend mode between the link and the text): `needs-review`.

Up to 60 links per page are compared. Set `visual.linkColor: false` to turn the check off.

### Overlap with axe-core

axe-core's [`link-in-text-block`](../static/link-in-text-block.md) (reported as `static/link-in-text-block`) catches the first case too. When both rules flag the same link in the same page state, the runner keeps **one** finding: the more severe one, and axe's when both are `violation`, with the other's evidence (the two colors and their contrast) merged in and `evidence.data.alsoReportedBy` naming the rule that was folded in. When axe leaves the link as an open question (`needs-review`) and this rule measures a `violation`, this rule's finding is kept. See [ADR 0005](../../adr/0005-overlapping-rules.md).

This rule also covers cases axe passes or skips: axe treats a link the same color as the text as passing, doesn't check links on a line of their own, and passes any link at 3:1 or more without looking at hover and focus.

**Limits.** Only links laid out inline are checked; links in navigation bars, lists of links and buttons styled as links have no text around them and are skipped. Hover is measured on the link's first line only. Visited-link colors aren't checked.

## How to fix

Keep the underline on links in text. It is the browser default, and it's the clearest cue:

```css
/* Before: color alone, 2.6:1 against the text */
.article a {
  color: #1f5f9e;
  text-decoration: none;
}

/* After: the underline is back */
.article a {
  color: #1f5f9e;
  text-decoration: underline;
}
```

If the design has no underline at rest, make the link color at least 3:1 against the text and add a cue other than color on hover and focus:

```css
.article a {
  color: #0a7a5a; /* 3.3:1 against #1a1a1a text, 5.3:1 against white */
  text-decoration: none;
}
.article a:hover,
.article a:focus {
  text-decoration: underline;
}
```

A bottom border, bold weight or an icon also works.

## WCAG

[SC 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) (A): color is not the only visual means of conveying information, indicating an action, prompting a response, or distinguishing a visual element. The Understanding document covers links in text, and techniques [G183](https://www.w3.org/WAI/WCAG22/Techniques/general/G183) and [F73](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73) describe the 3:1 contrast and the hover and focus cue.

## Examples

- Barrier: [`fixtures/site/visual/link-color-only.html`](../../../fixtures/site/visual/link-color-only.html) (among others, a link under 3:1 against the text that is underlined only on hover and focus)
- Correct pattern: [`fixtures/site/visual/link-color-only-ok.html`](../../../fixtures/site/visual/link-color-only-ok.html)
