---
id: widgets/unmarked-widget-keyboard
title: Tabs, accordions and menus built without ARIA open from the keyboard
engine: engine-widgets
wcag: [2.1.1]
tier: likely
---

# Tabs, accordions and menus built without ARIA open from the keyboard

**Rule:** `widgets/unmarked-widget-keyboard` · **WCAG:** 2.1.1 · **Tier:** `likely` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

Many sites build tabs, accordions and drop-down menus without any ARIA roles, so the widget contracts that start from roles never see them. This rule recognizes three of them by their structure:

- **Tabs:** two or more links in one list that point at panels (`href="#id"`, `data-target`, `data-bs-target` or `aria-controls`), where the panels share a parent and at most one is shown.
- **Accordion:** two or more headings with the same tag and classes (`h1` to `h6`, `dt`, `div`, `span`, `p`, `a`), each followed by hidden content, under one parent or one grandparent.
- **Drop-down menu:** a control followed by (or pointing at) a hidden list of two or more links.

Controls that are native buttons, contain one, or have a role, `aria-expanded` or `aria-haspopup` are marked components and are left to the other widget contracts. Focusable controls with no role and a pointer cursor are tested by [`widgets/custom-control-keyboard`](custom-control-keyboard.md) instead.

For each control whose content is hidden at load (at most four per component), on a fresh page each time, the engine moves the mouse over it, clicks it and checks that its content is now shown. Content that a hover already shows is left to engine-keyboard's hover checks, such as [`keyboard/hover-link-unreachable`](../keyboard/hover-link-unreachable.md). Then it focuses the control (or a link inside it) and presses Enter, then Space, each on a fresh page, and checks again. It uses the same safety rules as the other probes: no requests other than GET and HEAD, no navigation to another page, no new windows, cookies and storage put back.

## Who it affects

Keyboard-only and switch users can't open the other tabs, read the answers or reach the links in the menu. Screen reader users who browse with the virtual cursor may still read hidden content that is only visually hidden, but content removed with `hidden` or `display: none` is gone for them too.

## Tier

This rule never reports a `violation`, because the pattern is inferred from the page's structure, not declared by the page.

- `likely`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): a control that can take focus shows its content on a click, but Enter and Space on it do nothing. A common cause is a script that listens for `mousedown` or `pointerdown` instead of `click`.
- `needs-review`, WCAG 2.1.1: the click shows the content, but the control can't take focus at all, as in the GDS test "Concertina items don't get keyboard focus". Keyboard users may have another way to the same content, which the engine can't know. Answer: can keyboard users show this content another way?

## How to fix

Use native buttons for each control and the roles and states of the matching ARIA pattern:

```html
<!-- Accordion: a button with aria-expanded inside each heading -->
<h3>
  <button type="button" aria-expanded="false" aria-controls="answer-1">Are they waterproof?</button>
</h3>
<div id="answer-1" hidden>Yes, the upper has a waterproof membrane.</div>
```

Listen for `click`, not `mousedown` or `pointerdown`: browsers fire `click` for Enter and Space on buttons and for Enter on links. See the APG [tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), [accordion](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/) and [disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) patterns.

## Examples

- Barrier: [`fixtures/site/widgets/unmarked-widget-keyboard.html`](../../../fixtures/site/widgets/unmarked-widget-keyboard.html) (size tabs and an account menu that open on `pointerdown` and `mousedown`, and an FAQ of `<dt>` questions that can't take focus)
- Correct pattern: [`fixtures/site/widgets/unmarked-widget-keyboard-ok.html`](../../../fixtures/site/widgets/unmarked-widget-keyboard-ok.html) (the same content with the APG disclosure, tabs and accordion patterns, plus a table of contents that is not taken for tabs)
