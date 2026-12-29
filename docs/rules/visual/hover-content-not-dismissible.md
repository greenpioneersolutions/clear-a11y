---
id: visual/hover-content-not-dismissible
title: Hover or focus content cannot be dismissed
engine: engine-visual
wcag: [1.4.13]
tier: violation
---

# Hover or focus content cannot be dismissed

**Rule:** `visual/hover-content-not-dismissible` · **WCAG:** 1.4.13 · **Tier:** `violation` (`likely` when a capture shows nothing under the content) · **Engine:** `engine-visual`

## What it catches

A tooltip, popup or submenu appears on hover or focus, covers other content, and pressing Escape doesn't close it while the pointer and focus stay where they are.

## Who it affects

People who magnify the screen: the popup can cover exactly the text they are trying to read, and the only way to get rid of it is to move the pointer or focus away and lose their place. Also people with cognitive disabilities who are distracted by content they didn't ask for.

## How it's measured

1. **Triggers.** The engine collects likely hover and focus triggers: elements matched by CSS rules that reveal something else on `:hover`/`:focus`/`:focus-within`/`:focus-visible` (only when what they reveal is hidden now), navigation items with a hidden nested list of links, elements whose `aria-describedby` points at hidden content, `[data-tooltip]`, `[data-tippy-content]` and `[data-bs-toggle="tooltip"]`, a hidden `role="tooltip"` and the element next to it, `interestfor` and `popovertarget` pointing at a `popover="hint"`, `aria-haspopup` items in navigation, and elements with their own `mouseenter`, `mouseover`, `pointerenter`, `pointerover`, `focusin` or `focus` listener (read over the DevTools protocol, so tooltips built only with script are found). Containers bigger than half the screen and listeners on `document`, `window` or `<body>` don't count.
2. **One of each component first.** Triggers are grouped by component: where they were found, their tag and classes, and the kind of content they point at. The engine tests one trigger of each group before a second of any, up to 6 per page state (`visual.maxHoverTriggers`). Twenty copies of one help icon take one slot, so a different component further down still gets tested. A trigger inside another one goes first; when the outer one (a wrapper around a help button) then shows the same content on hover, it is the same component and its test stops there. In the page's other states (a menu or a dialog opened), only components the default state did not test are tested. Each finding records `triggersFound`, `components` and `triggersTested` in `evidence.data`. When whole components are left untested, the page view is reported as cut short by a cap (ADR 0026); copies of a tested component are not.
3. **Open, in two modes.** For each trigger the engine records which elements are visible, then moves the real mouse straight onto a point where the trigger itself is hit (one move, then 1px more), and diffs the visible set. The outermost new elements with text or images are the hover content. What appeared counts only while the pointer is still over the trigger. It then resets and does the same with focus: on the trigger, or the control around it, inside it or labelled by it. Content that appears on hover but not on focus is a keyboard problem (2.1.1, `keyboard/hover-only-content`) and isn't reported here. Each requirement is checked in each mode, and the finding names the modes that failed (`mode`, `modes`).
4. **Obscures?** It samples points of the new content with `elementsFromPoint`. If a control is underneath, or another element underneath has a line of its own text that the content overlaps, the content covers it. (The overlap is measured against the content's whole box, so a point that falls between two lines of a paragraph doesn't hide the paragraph.) Content that covers nothing (it pushes the page down instead), or that is an input error (`role="alert"`, `aria-invalid`), doesn't need to be dismissible.
5. **Escape.** With pointer and focus unchanged, it presses Escape. If the content is still visible, that's a `violation`.
6. **Covered content on screen.** For content that stayed, it hides the content for a moment and captures the area it covers. If text or a control is drawn there, the cover is confirmed. If the capture shows nothing there, the finding is `likely` instead of `violation`.

**Web components.** Trigger discovery also looks inside open shadow roots: the rules in each root's own `<style>` elements and adopted style sheets (`:host(:hover) .tip`, `:host(:focus-within) .tip`, and `:hover` or `:focus` rules on elements inside the root), a hidden `role="tooltip"` in the root (its host, when the tooltip is the root's top element), and `aria-describedby` resolved inside the same root, as the browser does. Opening, Escape, the pointer path and the clock work the same when the trigger or the content is inside a shadow root. Such findings name the element as `host >>> path` (for example `#plan-help >>> #plan-trigger`), the same form `visual/target-size` uses. Closed shadow roots can't be read by page scripts, so they aren't searched; when an element with its own hover or focus listener sits in one, the page view is reported incomplete for the three hover rules (ADR 0026), so a finding there is never taken as fixed.

While a trigger is tested, the page's timers run on a controlled clock (see [`visual/hover-content-not-persistent`](hover-content-not-persistent.md)), main-frame navigations are held back and `window.open` does nothing, so a focus handler can't take the page away.

With screenshots on, the finding has a crop of the trigger with its content shown (`evidence.screenshot`) and a crop of the covered area without the content (`evidence.data.beforeScreenshot`).

**Limits.** Triggers inside closed shadow roots, and triggers styled from cross-origin stylesheets (which can't be read), may be missed unless a listener or ARIA attribute gives them away. Browser-native `title` tooltips are exempt (the browser controls them) and not tested.

## How to fix

Close the popup on Escape without requiring the pointer or focus to move:

```js
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') tooltip.hidden = true;
});
```

CSS-only `:hover` tooltips can't do this on their own; add the small script, or show the content in a place where it covers nothing.

## WCAG

[SC 1.4.13 Content on Hover or Focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) (AA): dismissible, hoverable and persistent.

## Examples

- Barrier: [`fixtures/site/visual/hover-content-not-dismissible.html`](../../../fixtures/site/visual/hover-content-not-dismissible.html) (CSS-only tooltip over the next paragraph)
- Correct pattern: [`fixtures/site/visual/hover-content-not-dismissible-ok.html`](../../../fixtures/site/visual/hover-content-not-dismissible-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-script-tooltip.html`](../../../fixtures/site/visual/hover-content-script-tooltip.html) (a tooltip built only by listeners) and its [correct pattern](../../../fixtures/site/visual/hover-content-script-tooltip-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-many-icons.html`](../../../fixtures/site/visual/hover-content-many-icons.html) (one failing help icon after eight working ones) and its [correct pattern](../../../fixtures/site/visual/hover-content-many-icons-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-escape-focus.html`](../../../fixtures/site/visual/hover-content-escape-focus.html) (Escape works after hover, not after focus) and its [correct pattern](../../../fixtures/site/visual/hover-content-escape-focus-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-flyout-nav.html`](../../../fixtures/site/visual/hover-content-flyout-nav.html) (CSS fly-out menu) and its [correct pattern](../../../fixtures/site/visual/hover-content-flyout-nav-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-shadow-tooltip.html`](../../../fixtures/site/visual/hover-content-shadow-tooltip.html) (a web component's `:host(:hover)` tooltip over the next paragraph) and its [correct pattern](../../../fixtures/site/visual/hover-content-shadow-tooltip-ok.html)
- Correct pattern: [`fixtures/site/visual/hover-content-exempt-ok.html`](../../../fixtures/site/visual/hover-content-exempt-ok.html) (a `title` tooltip, and content that pushes the page down)
