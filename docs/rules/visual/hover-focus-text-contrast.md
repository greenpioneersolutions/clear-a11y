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
2. **Style groups.** Controls with the same tag, classes, role, text colors and backgrounds are styled alike and form one style group (wrappers that paint nothing, with a transparent background and no image, filter or blend mode, don't count, so links in lists of different depths can share a group); one control of each group stands for it. Controls with a hover or focus listener of their own (on the control, its text or an element above it, read over the DevTools protocol) form groups apart: script may change their look in ways CSS alone doesn't show.
3. **A quick check first.** CSS transitions are switched off while the check runs, so each style is read at its end value. With the pointer away and no focus, the look of each text element is read: its color, opacity, shadow, size and weight, and each background, filter and blend mode behind it. Then, for one control of each group, the browser is told to treat it as hovered (`:hover` on it, everything above it and the elements holding its words), then as focused from the keyboard (`:focus` and `:focus-visible` on it, `:focus-within` above it), through the DevTools protocol's `CSS.forcePseudoState`. No pointer move, no wait and no screenshot. A group whose text looks the same in both states shows its resting contrast, which the default-state rules judge: it needs no measurement. For each state that changes the look, the quick check also notes what measuring it stands for: when every changed text sits on a background that CSS alone decides (solid colors only, no image, filter, blend mode or mask on the way), with no text shadow, at full opacity, and nothing else is drawn over or under it at five points of its box, the text color, its threshold and that background. On such a background every glyph pixel has the same ratio, so the same text color on the same background with the same threshold measures the same on any control, whatever its class or place on the page.
4. **Rest, hover and focus, for real.** Only groups whose look changed in the quick check (or that it couldn't tell about), and the groups with their own listeners, are measured, and only in the states that change their look. A state whose look was already measured and passed elsewhere on the page (the same text color, threshold and solid background), or that looks exactly as the hover state just measured on the same control, isn't measured again, and a group with nothing left to measure is covered. A look that fails stands for nothing: every control that shares it is measured on its own, so each gets its own finding. Groups are measured in this order: first those with a state whose look the most groups share (one pass covers them all), then those with fewer states to show, then page order; groups with listeners of their own come last. Measuring goes up to `visual.maxHoverFocusContrast` (40) groups per page and about a fifth of the engine's time left, at least 5 seconds when the engine has the time (never more than 40% of the time left for that floor) and at most 15 seconds. The pointer moves onto the control at the middle of its box, or, when something else is hit there, at the middle of its first line box (a link that wraps across lines, whose box spans the text around it), or at other points across its box. The look is read again. Then the pointer moves away, Escape is pressed (so the browser treats the next focus as keyboard focus), and the control gets focus. The focus state counts only when the control matches `:focus-visible`, as it does for a keyboard user.
5. **Only text a state changes is measured.** A state that leaves the look unchanged (an underline, an outline or a border only) shows the text with its resting contrast, which the default-state rules judge. For text whose look changed, two screenshots of its box are taken while the state is shown: one as it is, one with only its glyphs transparent. The pixels that differ are the glyphs; the second shot is the exact background under each of them. The state's text color, with its opacity, is composited over each background pixel and the WCAG contrast ratio is computed, as for [`visual/contrast-over-background`](contrast-over-background.md). A measurement counts only when the control is still hovered or focused, and the text looks the same, after both shots.
6. **Compared with rest.** Text that fails in a state is measured at rest the same way. The state is reported only when it is worse than rest: text that already fails at rest is the default-state rules' finding ([`static/color-contrast`](../static/color-contrast.md), [`visual/contrast-over-background`](contrast-over-background.md)), and the hover or focus style didn't cause it.
7. **Verdict.** The median under the threshold in the state: `violation`. Only the worst 10% under it: `likely`. Fewer than 20 glyph pixels: no verdict. One finding per control names every state its text fails in, with the most severe tier.

Evidence: the state (`hover` or `focus`) and every state that fails (`states`), the median, 10th percentile and worst ratio, the threshold, the text color in that state and at rest, the median at rest (`restMedian`), the kind of control, per-state measurements under `hover` and `focus`, a suggested color, and a screenshot crop taken while the state was shown.

**Fix guidance.** The finding's fix names the state's selector (`:hover`, or `:focus` / `:focus-visible`) and the nearest color with the same hue whose contrast ratio is at least the threshold behind 90% of the measured pixels in that state (only lightness changes, in OkLab).

**Limits.**

- The page's own state only: moving the pointer would close a menu another state opened by hover. Controls inside menus and dialogs that open later are not measured in their hover or focus states.
- Top document only: controls in shadow roots and frames are not hovered or focused here.
- Controls hidden at rest (a skip link clipped until it gets focus) and `<input type="submit">` buttons, whose text is a value rather than text content, are not measured yet.
- A hover or focus style made with a CSS animation (keyframes) rather than a transition is read wherever the animation is when the shots are taken.
- No pass is recorded: axe-core asks nothing about hover or focus states.
- Repeats of a style group are not measured: the first control in page order stands for the others. A state that passed on a solid background stands for the same look on other controls, even when something about them that the look doesn't capture (the font, say) differs; a state that fails is always measured on each control.
- Style groups whose look changes, or that the quick check didn't reach, left unmeasured after the cap or the time limit mark the page view incomplete for this rule (ADR 0026) instead of passing silently. Groups whose look stays as at rest, or whose changed states were all covered by a look that passed, don't.
- A measurement that fails on a page that is still there (a screenshot that times out, say) leaves its group unmeasured, so the page view is marked incomplete the same way, and the check goes on to the next group. A control whose hover or focus handler loads another page ends the check there: it counts as measured as far as the page allowed, and the page view isn't marked incomplete for this rule. The context change itself is reported under SC 3.2.1 by the keyboard and states engines.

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

In a repo scan, when the state's text color comes from a design token in the repo (a CSS custom property, a Sass variable or a W3C Design Tokens JSON token), the fix names the token and its file and line, so you can change it once for every element that uses it (`evidence.data.designTokens`; see [Repo scanning](../../repo-scanning.md#design-tokens-the-token-behind-a-failing-color)).

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA). Text needs a contrast ratio of at least 4.5:1, or 3:1 when it is large; text in inactive components is exempt.

## Examples

- Barrier: [`fixtures/site/visual/hover-focus-text-contrast.html`](../../../fixtures/site/visual/hover-focus-text-contrast.html) (a link that turns pale blue on hover, and a button whose focus background leaves its dark text at about 2.1:1)
- Correct pattern: [`fixtures/site/visual/hover-focus-text-contrast-ok.html`](../../../fixtures/site/visual/hover-focus-text-contrast-ok.html) (a link that turns darker after a transition, navigation links and a button that invert to white on dark, states that only change a border or an underline, and a disabled button's pale hover text)
- Barrier: [`fixtures/site/visual/hover-focus-text-contrast-styles.html`](../../../fixtures/site/visual/hover-focus-text-contrast-styles.html) (fourteen link styles, where only the twelfth turns pale on hover)
- Correct pattern: [`fixtures/site/visual/hover-focus-text-contrast-styles-ok.html`](../../../fixtures/site/visual/hover-focus-text-contrast-styles-ok.html) (twenty link styles: fifteen change only an underline, a border, a shadow or an outline, and five change their colors to readable ones)
- Barrier: [`fixtures/site/visual/hover-focus-text-contrast-shared.html`](../../../fixtures/site/visual/hover-focus-text-contrast-shared.html) (two ticket buttons in different classes share one focus style, white on light coral: each gets its own finding)
- Correct pattern: [`fixtures/site/visual/hover-focus-text-contrast-shared-ok.html`](../../../fixtures/site/visual/hover-focus-text-contrast-shared-ok.html) (sixteen link styles share one readable hover and one readable focus style, measured once each)
- Barrier: [`fixtures/site/visual/hover-focus-text-contrast-wrapped.html`](../../../fixtures/site/visual/hover-focus-text-contrast-wrapped.html) (a link that wraps from the end of one line to the start of the next turns `#aaaaaa` on hover: it is hovered on its first line box)
