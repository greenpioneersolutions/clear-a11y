---
id: visual/non-text-contrast
title: Control boundary has low contrast
engine: engine-visual
wcag: [1.4.11]
tier: likely
---

# Control boundary has low contrast

**Rule:** `visual/non-text-contrast` · **WCAG:** 1.4.11 · **Tier:** `likely` · **Engine:** `engine-visual`

## What it catches

A text field, select or textarea whose border and fill are both too faint against the page (below 3:1), or an icon-only button whose border, fill and icon are all too faint. A common case: a `#ddd` border on white (about 1.4:1).

It also measures the checkboxes, radio buttons, switches and sliders a page draws itself: a box or ring, a switch track, or a slider's track and thumb that are too faint to find. A checked state that is too faint is reported by [`visual/state-change-contrast`](state-change-contrast.md).

## Who it affects

People with low vision, and anyone using a dim or glare-affected screen. If they can't see the field's boundary, they can't find where to type.

## How it's measured

The engine scrolls the control into view (inside any scrolling dialog or list too) and takes one screenshot of it as it is on screen, with 4px padding. Fixed content such as an open modal `<dialog>` is measured where people see it. A control that has focus is blurred first and focused again afterwards, so it is measured without its focus ring. A ring can reach 3:1 and hide a faint resting border, which people see everywhere else. When the checks are done, the page and every dialog or list that scrolls inside itself are put back where they were. For each side, the engine samples the middle 60% of:

- a line 2px **outside** the border box (the page behind the control),
- every pixel row or column **within** the border (inset, outset and native painting differ),
- a line 2px **inside** the border (the control's fill).

**Rings drawn with `box-shadow`.** Many design systems draw a field's boundary with a box shadow instead of a border: `border: 0; box-shadow: 0 0 0 1px #595959`. A shadow with no offset, a blur of 1px or less and a spread of 1px or more is a ring drawn just outside the field, so it is measured as part of the border: its rows count as "on" the border, and the line "outside" is taken 2px beyond the ring. Stacked rings (`0 0 0 1px white, 0 0 0 3px #595959`) are measured to the outer edge of the widest. A soft or offset shadow (`0 1px 2px rgba(0, 0, 0, 0.2)`) is not a ring and is not measured as one; an `inset` ring is inside the box, where the border samples already look. A ring that shows only while the field has focus is its focus style, not its boundary, and is left out.

It computes the contrast of the border against the outside per side, and of the fill against the outside. One side reaching 3:1 is enough (an underline-only field passes on its bottom edge). For icon-only buttons it also measures the icon: the 99th-percentile contrast of the inner pixels against the button's fill. If no cue reaches 3:1, the control is reported.

Only the part of the control that can be seen is captured: the viewport, cut by any dialog or list it scrolls inside. A control taller than the screen (a tall text area) or cut off by its container is judged by the sides that can be seen. It is reported only when each side that can't be seen has the same border width and color as one that was measured, and it has no box shadow (which can draw a cue on one side only). Otherwise it is skipped, so a strong underline below the screen is never reported as missing.

Each side is sampled where its edge is straight. Rounded corners bend away from the box, so a round radio button or the ends of a pill-shaped switch are sampled at the middle of the side, where the curve touches the box.

**Fields in web components.** Fields and buttons inside open shadow roots (design-system components) are measured too, and named with the selector axe-core uses (`#email-field >>> #email`). Same-origin frames aren't walked by this check.

**Custom checkboxes, radio buttons, switches and sliders.** The engine measures the box people see, never a control the browser draws:

- A native checkbox, radio button or range input with `appearance: none` is its own box.
- A checkbox or radio button that is visually hidden (or transparent over its box) is drawn by something else. The engine takes the styled element right after it, or the element its `<label>` draws as the box (a span with no text, 8 to 48px on a side, with a border, fill or shadow), or the label's absolutely positioned `::before` or `::after`. That box is found from computed styles, so it is checked against the screenshot: a side must show the box's computed border color, or its fill its computed background. If neither shows, the box is skipped rather than reported. A box that draws a ring outside itself at rest (an outer `box-shadow` or an `outline`) is skipped too, because the samples look inside the box and 2px outside it.
- An element with `role="checkbox"`, `"radio"`, `"switch"` or `"slider"` and no text of its own is its own box. One that holds text (a switch button with an "On" label) is measured by the box drawn inside it, such as its track.

For these boxes the engine also measures what is drawn inside: the 99th-percentile contrast of the inner pixels against the fill, as for icon buttons. A switch with a faint track but a dark thumb is not reported. A native checkbox or radio button that is checked is measured unchecked (its state is flipped without events for the screenshot, then put back), because its boundary is what identifies it. A slider is reported when no part of its box (the track or the thumb) reaches 3:1 against the page.

**Browser defaults are exempt.** Understanding 1.4.11 exempts controls whose look the author didn't change. A native checkbox, radio button or range input the browser draws (no `appearance: none`, `accent-color` included) is skipped. A text field, select, text area or button whose computed border and background are the same as a fresh copy of the same control in a style-free shadow root (same color scheme) is skipped too, even on a background where the browser's gray border is faint.

**A label right above a borderless field.** When a field without a border has a visible `<label>` at most 16px above it, and its fill reaches 3:1 against the label's area (the median color of the label's box), the field is recorded as a pass instead of a finding: the fill identifies it there, even if the color just around the field is close to it.

**The fix names the color and the rule behind it.** For a form field or a custom checkbox, radio button or switch, the finding's fix names the border side with the best contrast (or the `box-shadow` ring drawn as the border), the nearest color of the same hue with a contrast ratio of at least 3:1 against the page next to the control (only the lightness moves, in OkLab), and the author CSS rule that sets that color now, with its file and line and any custom property it uses: "The border color is set by `.field { border: 1px solid var(--line, #ddd) }` in site.css line 12. It comes from the custom property --line ...". The rule is read with CDP (`CSS.getMatchedStylesForNode`): a shorthand such as `border` and the side's longhand (`border-bottom-color`, or a logical property for a horizontal, left-to-right page) compete for the same color, and the one that wins the cascade is named as written. `evidence.data` gets `suggestedColor` and `colorRule` (`selector`, `property`, `value`, `source` and `sheet`, the same shape as the text contrast rules, so a repo scan maps it to the stylesheet line). A box drawn by `::before`/`::after`, and a control that had focus when it was measured (its `:focus` rules match again once focus is put back), get the suggested color without the rule. A control with no border and no ring gets a fix that asks for a border or fill with 3:1 against the page color next to it. Icon-only buttons and sliders keep the general fix.

It's `likely`, not `violation`, because SC 1.4.11 accepts other ways to identify a control (a visible label next to an unbordered field can be enough in some designs), which the engine can't judge.

**Limits.** Disabled controls (`disabled` or `aria-disabled="true"`) are skipped, since inactive components are exempt. Blurring a focused field can run the page's own blur handlers (for example, validation that shows an error), and focusing it again doesn't undo them. A custom box drawn by an inline `::before` (not absolutely positioned) isn't measured, because its place can't be read from computed styles. The state of a selected tab, an ARIA switch or checkbox, a pressed toggle button or a current link is measured by [`visual/state-indicator-contrast`](state-indicator-contrast.md). Informative icons and charts are measured by [`visual/graphic-contrast`](graphic-contrast.md). Measurement assumes device scale factor 1, which is what the runner uses.

## How to fix

```css
/* Before: about 1.4:1 */
input {
  border: 1px solid #ddd;
}
/* After: 4.5:1 */
input {
  border: 1px solid #767676;
}
```

For icon-only buttons, make the icon (or the button's border or fill) at least 3:1 against what's behind it.

For a custom checkbox, radio button or switch, give the box, ring or track a border or fill with at least 3:1 against the page:

```css
/* Before: about 1.6:1 */
.box {
  border: 2px solid #ccc;
}
/* After: 7:1 */
.box {
  border: 2px solid #595959;
}
```

For a slider, make the track or the thumb at least 3:1 against the page.

In a repo scan, when the border color of a field or custom control comes from a design token in the repo (a CSS custom property, a Sass variable or a W3C Design Tokens JSON token), the fix names the token and its file and line, so you can change it once for every element that uses it (`evidence.data.designTokens`; see [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color)).

## WCAG

[SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA): visual information required to identify user interface components and states has at least 3:1 contrast against adjacent colors.

## Examples

- Barrier: [`fixtures/site/visual/non-text-contrast.html`](../../../fixtures/site/visual/non-text-contrast.html)
- Correct pattern: [`fixtures/site/visual/non-text-contrast-ok.html`](../../../fixtures/site/visual/non-text-contrast-ok.html)
- Barrier in an open dialog on a scrolled page: [`fixtures/site/visual/non-text-contrast-dialog.html`](../../../fixtures/site/visual/non-text-contrast-dialog.html)
- Correct pattern in an open dialog on a scrolled page: [`fixtures/site/visual/non-text-contrast-dialog-ok.html`](../../../fixtures/site/visual/non-text-contrast-dialog-ok.html)
- Barrier hidden by a focus ring while the field has focus: [`fixtures/site/visual/non-text-contrast-focused.html`](../../../fixtures/site/visual/non-text-contrast-focused.html)
- Correct pattern with a text area taller than the screen, in an open dialog on a scrolled page: [`fixtures/site/visual/non-text-contrast-tall-ok.html`](../../../fixtures/site/visual/non-text-contrast-tall-ok.html)
- Barrier, a custom checkbox drawn by the span after a hidden input: [`fixtures/site/visual/non-text-contrast-checkbox.html`](../../../fixtures/site/visual/non-text-contrast-checkbox.html)
- Correct pattern, a custom checkbox: [`fixtures/site/visual/non-text-contrast-checkbox-ok.html`](../../../fixtures/site/visual/non-text-contrast-checkbox-ok.html)
- Barrier, round custom radio buttons: [`fixtures/site/visual/non-text-contrast-radio.html`](../../../fixtures/site/visual/non-text-contrast-radio.html)
- Correct pattern, round custom radio buttons: [`fixtures/site/visual/non-text-contrast-radio-ok.html`](../../../fixtures/site/visual/non-text-contrast-radio-ok.html)
- Barrier, a switch: [`fixtures/site/visual/non-text-contrast-switch.html`](../../../fixtures/site/visual/non-text-contrast-switch.html)
- Correct pattern, a switch: [`fixtures/site/visual/non-text-contrast-switch-ok.html`](../../../fixtures/site/visual/non-text-contrast-switch-ok.html)
- Barrier, a slider: [`fixtures/site/visual/non-text-contrast-slider.html`](../../../fixtures/site/visual/non-text-contrast-slider.html)
- Correct pattern, a slider: [`fixtures/site/visual/non-text-contrast-slider-ok.html`](../../../fixtures/site/visual/non-text-contrast-slider-ok.html)
- Barrier, a field in a web component's open shadow root: [`fixtures/site/visual/non-text-contrast-shadow.html`](../../../fixtures/site/visual/non-text-contrast-shadow.html)
- Correct pattern, a field in a web component's open shadow root: [`fixtures/site/visual/non-text-contrast-shadow-ok.html`](../../../fixtures/site/visual/non-text-contrast-shadow-ok.html)
- Correct pattern, a browser-default field on a gray band (exempt): [`fixtures/site/visual/non-text-contrast-default-ok.html`](../../../fixtures/site/visual/non-text-contrast-default-ok.html)
- Barrier, a borderless field with a faint `box-shadow` ring: [`fixtures/site/visual/non-text-contrast-ring.html`](../../../fixtures/site/visual/non-text-contrast-ring.html)
- Correct pattern, fields whose boundary is a `box-shadow` ring: [`fixtures/site/visual/non-text-contrast-ring-ok.html`](../../../fixtures/site/visual/non-text-contrast-ring-ok.html)
- Correct pattern, a borderless field whose fill stands out from its label's area: [`fixtures/site/visual/non-text-contrast-label-above-ok.html`](../../../fixtures/site/visual/non-text-contrast-label-above-ok.html)
