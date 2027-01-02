---
axe: color-contrast
title: Text with too little contrast against its background
wcag: [1.4.3]
---

# Text with too little contrast against its background

**Rule:** `static/color-contrast` · **WCAG:** 1.4.3 · **Tier:** `violation`, or `needs-review` when axe can't work out the background · **Engine:** `engine-static` (axe-core rule `color-contrast`)

## What it catches

Text whose color is too close to the color behind it. For each piece of visible text, axe-core works out the text color and the background color from the computed styles, including opacity, and compares them with the WCAG contrast formula:

- normal text needs a ratio of at least **4.5:1**;
- large text needs at least **3:1**. Large means at least 24px, or at least 18.66px when bold (18pt and 14pt).

Light gray body text (`#999` on white is 2.85:1), white text on a bright orange or green button, and placeholder-style hints used as real text are the usual findings.

When axe can't tell what is behind the text, for example a background image, a gradient, or another element overlapping it, it can't compute a ratio. Clear A11Y reports those as `needs-review` with a yes/no question. When the visual layer runs, it measures the real pixels behind the letters ([`visual/contrast-over-background`](../visual/contrast-over-background.md)), and when it can verify that the text passes, the question is dropped. That includes gradient text (`background-clip: text`, axe's "background gradient"). On text-heavy pages the visual layer measures one text element of each color pair first and goes past its 40-candidate default while time allows, so fewer of these questions are left open (#188).

axe doesn't check placeholder text or text added with CSS `::before`/`::after` at all. The visual layer measures both: [`visual/placeholder-contrast`](../visual/placeholder-contrast.md) and [`visual/generated-text-contrast`](../visual/generated-text-contrast.md).

axe reads the resting colors only. The visual layer hovers and focuses links and buttons and measures their text in those states too, when the state changes its colors ([`visual/hover-focus-text-contrast`](../visual/hover-focus-text-contrast.md)).

axe also asks when an element shows only symbols, such as an arrow link (`→`) or a check mark (`✓`): "only non-text characters". WCAG counts characters used as symbols as non-text content, so the bar is the 3:1 of SC 1.4.11, not 4.5:1. The visual layer measures those symbols on any background ([`visual/symbol-contrast`](../visual/symbol-contrast.md)): at 3:1 or more the question is dropped, and below 3:1 it becomes a measured finding that takes axe's question in, so the element gets one finding, not two. The same goes for one letter used as an icon, which axe finds "too short to determine if it is actual text content": a close button that shows "X" and is named "Close" (ACT rule afw4f7, Passed Example 7). A digit, or a letter the control's name repeats, stays text and keeps the 4.5:1 question.

axe also asks when another element is drawn over the text ("overlapped by another element"). In a state the state explorer opened on purpose, such as an open listbox or menu, the popup is meant to cover the page under it. When the only thing drawn over the text is that state's open popup (what an expanded control names in `aria-controls`, laid over the page with absolute or fixed positioning, or an open `<dialog>` or popover), the question is dropped: the text is measured in the default state, where it is visible. Questions about text covered by anything else, and every question in the default state, stay. A shown `role="tooltip"` laid over the page, or the tooltip the state's trigger names in `aria-describedby`, counts as an open popup too.

The popup's own text gets a different question: "partially overlaps other elements", because the popup lies across the page and axe can't tell which background is behind its text. The engine answers it from computed styles when the popup is on top at the start, middle and end of every line of the text, the first background behind the text is the popup's own fully opaque colour (no background image, and nothing from the text up to the root is translucent, filtered or blended), and the text has a contrast ratio of at least 4.5:1 on it (3:1 for large text). Otherwise the question stays. For example, a tooltip of `#fff` on `#1a1a1a` (17.4:1) is settled; `#777` on `#888` (about 1.3:1) keeps its question.

axe can't measure text inside an SVG (chart axis labels, legends, diagram labels): it treats the `<svg>` as an image behind the text, or asks because a label is a single character, so it asks about every one. The engine measures that text itself from computed styles when the answer is certain:

- the text has a plain fill colour (no gradient or pattern, no stroke);
- a solid colour is drawn behind its whole box: the last unrotated `<rect>` behind it that covers the box (inside its rounded corners and stroke), or, with no shape behind it, the first background colour from the `<svg>` up (white when there is none and the page doesn't ask for a dark colour scheme);
- no other shape, image or text lies across the box, nothing is drawn over it, and nothing from the text up to the root, or from the rect up to the SVG, is translucent, filtered, blended or masked.

Text with a contrast ratio of at least 4.5:1 (3:1 for large text, at the size it is drawn after the SVG's scaling) is dropped. Text under that keeps its question, with the measurement in `evidence.data.svgText` (`ratio`, `required`, `fill`, `background`). When the background can't be known, the question stays as axe asked it.

axe also can't see behind a `<select multiple>` or a `<select size="4">`: the browser draws it as a list box whose options lie over the select, so axe asks "overlapped by another element" about every one, on any page. The engine measures each enabled option with text from computed styles instead: its text colour against its own background (the selection highlight on a chosen option), or else the first background colour from the select up. When every option has a contrast ratio of at least 4.5:1 (3:1 for large text), the question is dropped. When one is under that, the question stays, with the weakest option's measurement in `evidence.data.listboxSelect` (`ratio`, `required`, `color`, `background`). The question also stays, as axe asked it, when something else is drawn over the select, anything on the way up is translucent or filtered, or an option's background is an image, a gradient or translucent.

Text that starts out of view gets a question too: the far columns of a wide table that scrolls sideways in its own region, or text pushed off to the right of a box that scrolls. axe reads what is drawn where the text is, and out of view the browser reports nothing there, so axe asks ("overlapped by another element", "partially obscured" or "outside the viewport"). For text that lies outside the window or outside a scrolling box, the engine scrolls it into view, reads what the browser draws under the middle of each line of its text, and puts every scroll position back. When the text is on top at each of those points, the first background under it is one solid colour (no image or gradient, nothing translucent, filtered or blended on the way, no text shadow), and the text has a contrast ratio of at least 4.5:1 (3:1 for large text), the question is dropped. Text under that keeps its question, with the measurement in `evidence.data.scrolledText` (`ratio`, `required`, `color`, `background`). Text that something else is drawn over, including a box that lets clicks through such as a fade over the edge of a table, keeps the question as axe asked it.

Text in a disabled control, text that is purely decorative and text in a logo are exempt from 1.4.3, and axe skips disabled controls.

Measured contrast can pass while colors are still set in a way that breaks when a reader uses their own colors: a text color set in HTML with no background color, or the other way round (W3C failure F24). That is a separate question, asked by [`static/color-without-background`](color-without-background.md).

## Who it affects

People with low vision, people with color vision deficiencies, and older people, whose contrast sensitivity drops with age. It also affects anyone reading a phone in sunlight or on a dim, cheap screen. Low-contrast text is one of the most common barriers on the web, and it makes a page tiring or impossible to read.

## How to fix

Change the text color, the background color, or both, until the pair reaches the ratio. Check the pair with a contrast checker (browser devtools show the ratio when you inspect a color) and keep the brand hue but make it darker or lighter.

**The finding suggests a color.** When axe reports both colors and the ratio it needs, a `violation` finding's fix names the nearest text color with the same hue that has a contrast ratio above that ratio: only the lightness changes (in OkLab, so the step looks even), darker or lighter, whichever is the smaller change. For example, `#777777` on white (4.48:1) gets `#767676` (4.54:1); large `#aaaaaa` text on white gets `#949494` (3.03:1); `#555555` on `#333333` gets the lighter `#9b9b9b` (4.54:1). When no text color of that hue can get there (only possible with a custom ratio above about 4.58:1), the fix names the nearest background color instead. The evidence has the same as data: `suggestedColor` and `suggestedRatio`, plus `suggestedFor: "background"` when it is the background, the same keys as the visual layer's contrast findings. The colors are the ones axe measured, with any opacity already applied: if the text or a parent is faded with `opacity`, remove the opacity too. There is no suggestion for `needs-review` findings, where axe couldn't be sure of the colors, or when a text shadow was part of axe's calculation.

```css
/* Before: 2.85:1 */
.note {
  color: #999999;
}
/* After: 7.0:1 on white */
.note {
  color: #595959;
}
```

Watch for these causes too:

- **Opacity.** `opacity: 0.6` on text, or on a parent, fades the text into the background. axe includes it in the calculation, so pick a solid color that passes instead.
- **Large text only gets 3:1 when it is really large.** A 20px heading in normal weight still needs 4.5:1.
- **Buttons and badges.** White text on a light brand color often fails. Darken the background (or use dark text) for the button's normal, hover and focus states.

**React and Vue:** nothing differs; the fix is in the CSS. When colors come from a design system or a theme (for example a "muted" or "secondary" text token), fix the token once so every component that uses it passes.

**The finding names the design token.** In a repo scan (`clear-a11y scan <repo path>` with Storybook or `--boot`), when the failing text color is the value of a design token in the repo, the fix names it: a CSS custom property, a Sass variable or a token in a W3C Design Tokens JSON file, with its file and line. For example: "The text color #777777 is the value of the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676." Change the token, and every element that uses it gets the fix. axe reports only the color, not the CSS rule, so this is a value match: when several tokens share the color, the fix lists them (up to five) and says so, and you pick the one the element uses. The same data is in `evidence.data.designTokens`. See [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color).

## Correct pattern

A pricing card where every piece of text passes. The large price uses the 3:1 large-text threshold; everything else reaches 4.5:1 or more.

```css
.plan {
  background: #ffffff;
  color: #1a1a1a; /* 17.4:1 */
}
.plan .note {
  color: #595959; /* 7.0:1 on white */
}
.plan .price {
  /* Large text (32px bold) needs only 3:1. This is 3.03:1. */
  color: #949494;
  font-size: 2rem;
  font-weight: 700;
}
.plan .badge {
  background: #fff8e1;
  color: #6b5300; /* 6.9:1 */
}
.plan button {
  background: #1a5fb4;
  color: #ffffff; /* 6.3:1 */
  border: 0;
  padding: 0.75rem 1.25rem;
  font: inherit;
}
```

```html
<section class="plan" aria-labelledby="pro">
  <h2 id="pro">Pro plan <span class="badge">Most popular</span></h2>
  <p class="price">12 euros a month</p>
  <p class="note">Prices exclude VAT. Cancel any time before renewal.</p>
  <button type="button">Start free trial</button>
</section>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/pricing --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/color-contrast` no longer fires on that element. For `needs-review` findings, include the visual layer (`--engines static,visual`) so the real pixels behind the text are measured.

## Examples

- Barrier: [`fixtures/site/static/low-contrast.html`](../../../fixtures/site/static/low-contrast.html) (fine print in `#b0b0b0` on white, about 2.2:1)
- Correct pattern: [`fixtures/site/static/color-contrast-ok.html`](../../../fixtures/site/static/color-contrast-ok.html) (the code above)
- SVG text: [`fixtures/site/static/svg-text-low-contrast.html`](../../../fixtures/site/static/svg-text-low-contrast.html) (`#aaa` on white and `#777` on `#555`, which keep their questions) and [`fixtures/site/static/svg-text-contrast-ok.html`](../../../fixtures/site/static/svg-text-contrast-ok.html) (measured and settled)
- Text out of view: [`fixtures/site/static/color-contrast-scrolled-ok.html`](../../../fixtures/site/static/color-contrast-scrolled-ok.html) (a timetable whose later columns start to the right of the window, in a region that scrolls sideways; scrolled into view, measured and settled)

## Further reading

- [axe-core rule `color-contrast` on Deque University](https://dequeuniversity.com/rules/axe/4.14/color-contrast)
- [Understanding SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (W3C)
- Related Clear A11Y rules: [`visual/contrast-over-background`](../visual/contrast-over-background.md) (text over images and gradients) and [`visual/non-text-contrast`](../visual/non-text-contrast.md) (icons, borders and focus indicators, SC 1.4.11)
