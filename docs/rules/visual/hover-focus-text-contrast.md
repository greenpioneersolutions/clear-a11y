---
id: visual/hover-focus-text-contrast
title: Low contrast text on hover or focus
engine: engine-visual
wcag: [1.4.3]
tier: violation
---

# Low contrast text on hover or focus

**Rule:** `visual/hover-focus-text-contrast` · **WCAG:** 1.4.3 · **Tier:** `violation` (median fails) / `likely` (part fails) · **Engine:** `engine-visual`

## What it catches

The text of a link, button or other control that becomes hard to read while it is hovered or has keyboard focus. Its contrast ratio, measured on the real pixels behind its letters in that state, is under 4.5:1 (3:1 for large text), and lower than at rest. Two common causes:

- a `:hover` style that turns a link pale, such as `#0b57d0` at rest (6.4:1 on white) and `#a8c1ec` on hover (about 1.8:1);
- a `:focus` or `:focus-visible` style that changes a button's background and leaves its text color alone, such as dark text `#1a1a1a` on a slate `#3d4f63` focus background (about 2.1:1).

SC 1.4.3 applies to text in every state people see it in. Rules scanners like axe-core read the resting colors only.

## Who it affects

People with low vision, older readers, and anyone on a phone in sunlight. They lose the label of a link or button just as they point at it or tab to it, when they most need to read it to decide whether to press it. Keyboard users see the focus style on every control they pass on the way.

## How it's measured

1. **Candidates.** Links, buttons, `<summary>` elements and controls with a link, button, tab, menu item, option or switch role, in the page's own state (default), with words in them, drawn, and not disabled. A disabled control is an inactive component, which SC 1.4.3 exempts. The elements that hold the control's words (the control or up to three inside it) are measured.
2. **One of each style first.** Controls with the same tag, classes, role, text colors and backgrounds are styled alike, so one of each is measured first, then the repeats, up to `visual.maxHoverFocusContrast` (10) per page and about a fifth of the engine's time left (at most 15 seconds).
3. **Rest, hover and focus.** CSS transitions are switched off while the check runs, so each style is read at its end value. The pointer moves away and focus is taken away; the look of each text element is read: its color, opacity, shadow, size and weight, and each background, filter and blend mode behind it. Then the pointer moves onto the control, and the look is read again. Then the pointer moves away, Escape is pressed (so the browser treats the next focus as keyboard focus), and the control gets focus. The focus state counts only when the control matches `:focus-visible`, as it does for a keyboard user.
4. **Only text a state changes is measured.** A state that leaves the look unchanged (an underline, an outline or a border only) shows the text with its resting contrast, which the default-state rules judge. For text whose look changed, two screenshots of its box are taken while the state is shown: one as it is, one with only its glyphs transparent. The pixels that differ are the glyphs; the second shot is the exact background under each of them. The state's text color, with its opacity, is composited over each background pixel and the WCAG contrast ratio is computed, as for [`visual/contrast-over-background`](contrast-over-background.md). A measurement counts only when the control is still hovered or focused, and the text looks the same, after both shots.
5. **Compared with rest.** Text that fails in a state is measured at rest the same way. The state is reported only when it is worse than rest: text that already fails at rest is the default-state rules' finding ([`static/color-contrast`](../static/color-contrast.md), [`visual/contrast-over-background`](contrast-over-background.md)), and the hover or focus style didn't cause it.
6. **Verdict.** The median under the threshold in the state: `violation`. Only the worst 10% under it: `likely`. Fewer than 20 glyph pixels: no verdict. One finding per control names every state its text fails in, with the most severe tier.

Evidence: the state (`hover` or `focus`) and every state that fails (`states`), the median, 10th percentile and worst ratio, the threshold, the text color in that state and at rest, the median at rest (`restMedian`), the kind of control, per-state measurements under `hover` and `focus`, a suggested color, and a screenshot crop taken while the state was shown.

**Fix guidance.** The finding's fix names the state's selector (`:hover`, or `:focus` / `:focus-visible`) and the nearest color with the same hue whose contrast ratio is at least the threshold behind 90% of the measured pixels in that state (only lightness changes, in OkLab).

**Limits.**

- The page's own state only: moving the pointer would close a menu another state opened by hover. Controls inside menus and dialogs that open later are not measured in their hover or focus states.
- Top document only: controls in shadow roots and frames are not hovered or focused here.
- Controls hidden at rest (a skip link clipped until it gets focus) and `<input type="submit">` buttons, whose text is a value rather than text content, are not measured yet.
- A hover or focus style made with a CSS animation (keyframes) rather than a transition is read wherever the animation is when the shots are taken.
- No pass is recorded: axe-core asks nothing about hover or focus states.
- Style groups left unmeasured after the cap or the time limit mark the page view incomplete for this rule (ADR 0026) instead of passing silently.

## How to fix

Check the text color against the background shown in each state, not only at rest:

```css
/* Before: the link turns pale on hover (about 1.8:1) */
a:hover {
  color: #a8c1ec;
}
/* After: darker on hover (about 10:1 on white) */
a:hover {
  color: #083a8c;
}

/* Before: the focus background changes, the dark text stays (about 2.1:1) */
.button:focus-visible {
  background: #3d4f63;
}
/* After: change the text color with the background (about 12:1) */
.button:focus-visible {
  background: #0b3d75;
  color: #ffffff;
}
```

A state that only adds an underline, a thicker border or a focus outline keeps the resting contrast.

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). Text needs a contrast ratio of at least 4.5:1, or 3:1 when it is large; text in inactive components is exempt.

## Examples

- Barrier: [`fixtures/site/visual/hover-focus-text-contrast.html`](../../../fixtures/site/visual/hover-focus-text-contrast.html) (a link that turns pale blue on hover, and a button whose focus background leaves its dark text at about 2.1:1)
- Correct pattern: [`fixtures/site/visual/hover-focus-text-contrast-ok.html`](../../../fixtures/site/visual/hover-focus-text-contrast-ok.html) (a link that turns darker after a transition, navigation links and a button that invert to white on dark, states that only change a border or an underline, and a disabled button's pale hover text)
