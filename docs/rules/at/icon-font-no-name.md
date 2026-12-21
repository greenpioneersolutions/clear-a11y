---
id: at/icon-font-no-name
title: Name made only of icon-font characters
engine: engine-at
wcag: [1.1.1]
tier: likely
---

# Name made only of icon-font characters

**Rule:** `at/icon-font-no-name` · **WCAG:** 1.1.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A link, button, menu item or tab drawn with an icon font (Font Awesome, Material Symbols, a custom icon set) whose only name is the icon's character:

```html
<button class="icon" type="button">&#xF07A;</button>

<a class="icon" href="/search">&#xE8B6;</a>
```

Icon fonts put their pictures in Unicode's Private Use Areas (U+E000 to U+F8FF and two supplementary planes). Those code points have no meaning. The name isn't empty, so axe-core's `button-name` and `link-name` pass it.

The rule builds the name the way browsers do: `aria-labelledby`, `aria-label`, then the element's contents (text, image alt text, and CSS `::before`/`::after` content of it and its exposed descendants), then `title`. It reports a visible control when that name contains private-use characters and nothing else with letters or digits. It leaves alone:

- a control with an `aria-label`, `aria-labelledby` or `title` that has words;
- an icon hidden with `aria-hidden="true"`, beside visible words;
- CSS content with an empty alternative (`content: "\f07a" / "";`), which is hidden, or with a text alternative (`content: "\f07a" / "Basket";`), which names the control;
- a control with no name at all, which axe-core's name rules report.

At most 10 findings per page.

## Who it affects

- Screen reader users hear "button" or "link" and nothing else, or a garbled sound, and can't tell what the control does.
- Voice control users have no word to say to press it.
- When the icon font fails to load (blocked fonts, a slow network, a user font setting), sighted users see an empty box too.

## Tier

`likely`. A private-use character is never a meaningful name, but the browser may still compute a name from somewhere the engine doesn't read. [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) requires controls to have a name that describes their purpose; [Understanding 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) covers the same name.

## Evidence

`evidence.data.codePoints` lists the private-use characters that make up the name, for example `["U+F07A"]`.

## How to fix

Give the control a real name, and hide the icon itself.

```html
<!-- Visible text -->
<button type="button"><span class="icon" aria-hidden="true">&#xF07A;</span> Basket</button>

<!-- Icon only: hidden text or aria-label -->
<button type="button">
  <span class="icon" aria-hidden="true">&#xF07A;</span><span class="visually-hidden">Basket</span>
</button>
<button type="button" aria-label="Basket">
  <span class="icon" aria-hidden="true">&#xF07A;</span>
</button>
```

For an icon inserted with CSS, give the content an empty alternative so it is hidden, and name the control in the HTML:

```css
.search::before {
  content: '\e8b6' / '';
  font-family: 'Trail Icons';
}
```

## Examples

- Barrier: [`fixtures/site/at/icon-font-no-name.html`](../../../fixtures/site/at/icon-font-no-name.html)
- Correct pattern: [`fixtures/site/at/icon-font-no-name-ok.html`](../../../fixtures/site/at/icon-font-no-name-ok.html)
