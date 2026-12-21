---
id: keyboard/title-only-content
title: Text in a title tooltip the keyboard can't reach
engine: engine-keyboard
wcag: [2.1.1]
tier: needs-review
---

# Text in a title tooltip the keyboard can't reach

**Rule:** `keyboard/title-only-content` · **WCAG:** 2.1.1 · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

An element that can't take keyboard focus has a `title` attribute with words that aren't shown anywhere else on the page:

```html
<p>
  Permit fee:
  <span class="note" title="The fee is waived if you hold a Blue Badge.">£30 a year</span>
</p>
<span class="badge" title="Zone C covers the streets between the station and the river."
  >Zone C</span
>
```

Browsers show a `title` only as a small tooltip while the mouse pointer rests on the element. They never show it on keyboard focus, and this element can't take focus anyway.

The rule leaves out:

- titles that repeat the element's own text (`<span title="£30 a year">£30 a year</span>`), or whose words (20 characters or more) are on screen elsewhere on the page;
- elements a keyboard user can focus, and elements inside a link, button or other focusable control, or inside a `<label>` or `<legend>`;
- elements whose `title` is a name or that other rules check: images, frames, objects, media, form fields, links, buttons, SVG, widget roles and `role="img"`;
- abbreviations: `<abbr title="...">` is how HTML expands an abbreviation (technique [H28](https://www.w3.org/WAI/WCAG22/Techniques/html/H28));
- titles with fewer than two letters or digits.

Several elements with the same title text (a status icon on every row) are one finding, which lists up to five more of them. Up to `keyboard.maxFindingsPerRule` findings per page.

## Who it affects

Keyboard-only users, switch users and many voice control users who can see the screen never see the text. Touch screen users can't hover either. Some screen readers read a `title`, others don't, depending on the element and the settings.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard. Reading extra information is part of that when the information matters. The `title` attribute is drawn by the browser, not the page, and [Understanding 1.4.13](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) notes that user agents control how it is shown. Whether the text matters (a condition, a warning) or is a nice extra (a longer version of a label) is a judgment call, so the rule is always `needs-review`. It asks: "This text is only in a title attribute, which browsers show as a tooltip while the mouse pointer rests on the element, and the keyboard can't reach the element. Can keyboard users who can see the screen do without this text?"

## How to fix

Put the information in visible text:

```html
<!-- Before -->
<p>Permit fee: <span title="The fee is waived if you hold a Blue Badge.">£30 a year</span></p>

<!-- After: the condition is text on the page -->
<p>Permit fee: £30 a year. The fee is waived if you hold a Blue Badge.</p>
```

If it has to stay a tooltip, attach it to a real control that shows it on focus as well as on hover, and point `aria-describedby` at it:

```html
<button type="button" aria-describedby="zone-tip">Zone C</button>
<span id="zone-tip" role="tooltip" hidden
  >Zone C covers the streets between the station and the river.</span
>
```

Keep `title` only for text that repeats what is already on screen.

**React and Vue:** the same markup. Render the extra text as a visible hint, or use a tooltip component anchored on a `<button>` that opens on focus.

## How it's detected

In the default state the engine reads the first 500 elements with a non-empty `title` attribute. For each it reads whether the element is visible, whether it or a control around it takes focus with Tab, whether it is inside a label, its own visible text, and whether the title text is on screen as visible text elsewhere. Nothing is hovered or focused, so the check costs one page read.

## Limitations

- Whether a screen reader reads the title isn't checked: the question is about people who can see the screen.
- A title shown some other way by a script (a custom tooltip that copies `title` into the page on focus) looks the same as a plain title. Answer "yes" to the question for those.
- Elements past the first 500 with a `title` aren't read.

## Examples

- Barrier: [`fixtures/site/keyboard/title-only-content.html`](../../../fixtures/site/keyboard/title-only-content.html)
- Correct pattern: [`fixtures/site/keyboard/title-only-content-ok.html`](../../../fixtures/site/keyboard/title-only-content-ok.html)
