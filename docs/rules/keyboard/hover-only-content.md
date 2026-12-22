---
id: keyboard/hover-only-content
title: Content shown on hover that the keyboard can't show
engine: engine-keyboard
wcag: [2.1.1]
tier: likely
---

# Content shown on hover that the keyboard can't show

**Rule:** `keyboard/hover-only-content` · **WCAG:** 2.1.1 · **Tier:** `likely`, or `needs-review` when the same words are available elsewhere · **Engine:** `engine-keyboard`

## What it catches

A tooltip, help bubble or hint that appears when the mouse pointer rests on something, but that keyboard focus never shows. Common cases:

- a "?" icon next to a form label whose hint opens with a CSS `:hover` rule only (the GDS "tooltips don't receive keyboard focus" page);
- a tooltip library (Bootstrap, Tippy and the like) attached to a `<span>` or an icon that can't take focus, or set to open on `mouseenter` only;
- an abbreviation or term explained in a bubble that opens on hover;
- a tooltip drawn only with CSS generated content, such as `.tip:hover::after { content: attr(data-tip) }`, with no rule that shows it on focus.

Text kept in a `title` attribute is a different check, [`keyboard/title-only-content`](title-only-content.md), because the browser, not the page, draws that tooltip.

Menus of links that open on hover are a different check, [`keyboard/hover-link-unreachable`](hover-link-unreachable.md). Whether hover content can be dismissed, hovered and stays put is 1.4.13, checked by the visual engine's `visual/hover-content-*` rules.

## Who it affects

Keyboard-only users, switch users and many voice control users never see the information. When it explains a form field (where to find a number, what format to use), they have to guess.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard, and showing extra information is functionality ([F54](https://www.w3.org/WAI/WCAG22/Techniques/failures/F54): using only pointing-device-specific event handlers).

- `likely` when the hover shows text, and nothing a keyboard user can focus shows it. The engine proved the hover shows it and focus doesn't, but the information may still be somewhere it can't see.
- `needs-review` when the same text is already on screen elsewhere on the page (20 characters or more), or is in the accessible name or description of the control a keyboard user would focus (`aria-label`, `aria-labelledby`, `aria-describedby`, `title`, its label). Screen reader users then hear it, but sighted keyboard users may still not see it. A person answers: "Can keyboard users who can see the screen get this information without hovering?"

## How to fix

Show the content on focus too, from something a keyboard user can focus (the field itself, or a real control):

```html
<!-- Before: the hint shows on hover only -->
<label for="licence">
  Driving licence number
  <span class="hint-wrap"
    ><span class="hint-icon">?</span
    ><span class="hint-text">Section 5 of your photocard.</span></span
  >
</label>
<style>
  .hint-text {
    display: none;
  }
  .hint-wrap:hover .hint-text {
    display: block;
  }
</style>

<!-- After: the hint shows on hover and while the field has focus, and the field points to it
     with aria-describedby so screen readers read it too -->
<div class="hint-wrap">
  <label for="licence">Driving licence number</label>
  <span id="licence-hint" class="hint-text">On the front of your photocard.</span>
  <input id="licence" aria-describedby="licence-hint" />
</div>
<style>
  .hint-text {
    display: none;
  }
  .hint-wrap:hover .hint-text,
  .hint-wrap:focus-within .hint-text {
    display: block;
  }
</style>
```

For a tooltip library, put it on a `<button>` (or a link) and keep its focus trigger on (Bootstrap's default `trigger: 'hover focus'`). For help about a form field, the simplest fix is no tooltip: show the hint as text under the label and point the field's `aria-describedby` at it.

**React:** render a `<button type="button">` as the tooltip anchor and show the tooltip from `onFocus`/`onBlur` as well as `onMouseEnter`/`onMouseLeave`. **Vue:** the same with `@focus`/`@blur`.

## How it's detected

In the default state the engine first reads the stylesheets for tooltips drawn with CSS generated content, without hovering anything:

1. it collects the readable style rules (inside `@media`, `@supports` and `@layer` too) whose selector uses `:hover` and ends in `::before` or `::after`, and that set `content`, `display`, `visibility`, `opacity` or `transform`. Selectors that also name a focus pseudo-class (`:is(:hover, :focus)`), nest `:hover` in parentheses, or would match any element are left out. Stylesheets from another origin can't be read;
2. it finds the elements each rule applies to: the element that is hovered (`.tip` in `.tip:hover::after`, `.card` in `.card:hover .tip::after`) and the element whose pseudo-element shows. It keeps those whose pseudo-element draws nothing now (no `content`, `display: none`, `visibility: hidden`, `opacity: 0` or scaled to nothing);
3. it reads the text the rule would draw from its `content`, or from the pseudo-element's own `content` when the hover rule only shows it: quoted strings and `attr()` values, in order. Text with fewer than two letters or digits (an arrow, an icon font) and text the element already shows (a link effect that draws its own text again) are left out;
4. it moves focus the way a keyboard user would, as in step 4 below, and checks for up to 350 ms whether the pseudo-element draws the same text.

At most `keyboard.maxHoverContentProbes` elements are focused for this, sampled by rule the same way as the hover triggers below.

Then the engine finds elements that show something on hover with the shared discovery in `@clear-a11y/browser` (`findHoverTriggers`): stylesheet rules that show hidden content under `:hover`, elements whose `aria-describedby` points at hidden content, and tooltip data attributes (`data-tooltip`, `data-tippy-content`, `data-bs-toggle="tooltip"`). It hovers up to `keyboard.maxHoverContentProbes` of them (default 8; `0` turns the check off), from up to three times as many candidates (at most 40), in document order.

Pages often repeat one component, such as a help icon next to every feature in a list. Triggers with the same shape (tag, classes, attribute names, role, parent's tag and classes, and how discovery found them) behave the same, so once the first two of a shape gave no finding, the rest of that shape is skipped and the probes go to triggers that look different. A shape that gave a finding keeps being hovered. For each trigger it hovers, it:

1. moves the real mouse pointer straight onto it and records what became visible (new or newly shown elements with text, outermost only). If the pointer is no longer over it by then (other hover content moved it away), it skips the element, since what showed may not be its own;
2. skips it when that content holds a link or a form control, or when it is still showing half a second after the pointer moved away (it was opened, not shown on hover). Content that goes away sooner ends that wait at once;
3. finds where a keyboard user would go: the element itself if it takes focus with Tab, the control around it, the field its `<label>` labels, or a control inside it;
4. moves focus there with Shift+Tab and Tab back (so `:focus-visible` rules apply) and checks whether the same elements or the same text show. The same elements showing ends the wait early; otherwise it waits 350 ms for new elements with the same text.

The check only moves the pointer and focus; it never clicks. It has a fifth of the page time limit; when it runs out, the page view is listed with reason `time-budget` for this rule.

## Limitations

- Browser tooltips from the `title` attribute are drawn by the browser, not the page; [`keyboard/title-only-content`](title-only-content.md) asks about them.
- For tooltips drawn with CSS generated content, the hover side is read from the stylesheets, not measured: a later rule that hides the pseudo-element again on hover isn't seen. A script that shows the text on focus by adding a class is seen, because focus is measured.
- A copy of a repeated component that behaves differently from the first two of its shape (same tag, classes, attributes and parent, but its own script) is skipped, so one broken copy among working ones can be missed. A copy with other classes or another parent, such as the older help icon in [`hover-content-many-icons.html`](../../../fixtures/site/visual/hover-content-many-icons.html), is a shape of its own and is hovered.
- Triggers found only by a `mouseenter` listener (no stylesheet rule, `aria-describedby` or tooltip attribute) are not discovered yet (#211).

## Examples

- Barrier: [`fixtures/site/keyboard/hover-only-content.html`](../../../fixtures/site/keyboard/hover-only-content.html) (a GDS-style CSS hint inside a field label, and a Bootstrap-style tooltip on a span)
- Barrier: [`fixtures/site/keyboard/hover-only-content-css.html`](../../../fixtures/site/keyboard/hover-only-content-css.html) (tooltips drawn with `:hover::after` on a span and on a button)
- Correct pattern: [`fixtures/site/keyboard/hover-only-content-ok.html`](../../../fixtures/site/keyboard/hover-only-content-ok.html)
- Correct pattern: [`fixtures/site/keyboard/hover-only-content-css-ok.html`](../../../fixtures/site/keyboard/hover-only-content-css-ok.html) (a generated-content tooltip shown on `:hover` and `:focus-visible`)
