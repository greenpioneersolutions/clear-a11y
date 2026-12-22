---
axe: target-size
title: Small target too close to its neighbors
wcag: [2.5.8]
---

# Small target too close to its neighbors

**Rule:** `static/target-size` · **WCAG:** 2.5.8 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `target-size`)

## What it catches

A button, link, form control or other interactive element that is smaller than 24 by 24 CSS pixels and sits so close to another target that it is easy to hit the wrong one. A small target still passes when it has room around it: a circle 24 pixels across, centered on it, must not overlap a neighboring target or the circle of a neighboring small target. That is WCAG's spacing rule.

The usual causes are pagination links, icon buttons in a toolbar, "x" buttons on tags and chips, and controls styled with `padding: 0`. Default browser buttons are about 21 pixels tall, so unstyled buttons that touch or are stacked can be reported too, although WCAG's exception for controls sized by the browser may cover them.

What axe skips:

- links inside a sentence or a paragraph of text, which WCAG exempts;
- elements that can't be focused, since they aren't controls.

axe asks a person to check (`needs-review`) when the target or its close neighbor isn't in the Tab order, when the target's content spills outside it, or when it is partly covered by something it can't measure exactly. axe also can't apply two of WCAG's exceptions: a larger control on the same page that does the same thing, and a control whose size the browser sets and the page doesn't change. Answer the question, or ignore the finding, when one of those applies.

axe-core turns this rule off by default. Clear A11Y runs it because it is part of WCAG 2.2 AA. Clear A11Y's [`visual/target-size`](../visual/target-size.md) measures the same thing in the rendered page and goes further: it measures the area that takes the click (a `::after` hit area, the label of a checkbox), finds a larger link to the same address, and tells a size the page set from the browser's default. So it settles this rule ([ADR 0034](../../adr/0034-settling-rules.md)). When both flag the same target in the same page state and viewport, the runner reports it **once**, under `visual/target-size` with its tier, and this rule's evidence is merged in (`evidence.data.alsoReportedBy` lists `static/target-size`). When `visual/target-size` measured the target and cleared it (its click area is large enough, an exception applies, or it is spaced out), this rule's finding on it is resolved: it moves to the scan result's `resolved` list with the measurement that settled it. With engine-visual off (`--only static`), this rule reports on its own as before.

## Who it affects

People with tremors or limited dexterity, people who use a head pointer or a stylus, people with large fingers, and anyone using a phone on the move. They press the wrong link, or have to try several times. A wrong tap can be costly: the next page instead of the one they wanted, or "delete" instead of "edit".

## How to fix

Make each target at least 24 by 24 pixels, with padding or `min-width` and `min-height`. Make the clickable element bigger, not just the icon inside it. 44 by 44 pixels is better still: it is the size WCAG's stricter 2.5.5 (AAA) asks for, and close to what Apple (44 points) and Google (48 dp) recommend for touch. If a target can't grow, give it room instead: a 24-pixel circle centered on it must touch no other target.

```css
/* Before: 12px links packed together */
.pager a {
  font-size: 12px;
  padding: 0;
}

/* After: each link is a 44px square */
.pager a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
}
```

**React and Vue:** nothing differs. The fix is in CSS. If a component library sets the size, look for a `size` prop on its buttons, or override the class it renders.

## Correct pattern

A results pager whose links are 44-pixel squares, and a group of formatting buttons whose icons are 44-pixel squares with a 4-pixel gap. Each icon button is named with the word people use for its icon.

```css
.pager,
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.pager a,
.toolbar button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  box-sizing: border-box;
}
.toolbar button {
  padding: 0;
}
```

```html
<nav aria-label="Pages of results">
  <ul class="pager">
    <li><a href="?page=1" aria-current="page">1</a></li>
    <li><a href="?page=2">2</a></li>
    <li><a href="?page=3">3</a></li>
    <li><a href="?page=2">Next page</a></li>
  </ul>
</nav>

<div class="toolbar" role="group" aria-label="Formatting">
  <button type="button" aria-label="Bold">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M4 2h5a3 3 0 0 1 0 6H4zM4 8h6a3 3 0 0 1 0 6H4z"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  </button>
  <button type="button" aria-label="Italic">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M7 2h6M3 14h6M10 2 6 14" fill="none" stroke="currentColor" stroke-width="2" />
    </svg>
  </button>
</div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/results --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/target-size` no longer fires on that target. Add the visual layer (`--engines static,visual`) to check [`visual/target-size`](../visual/target-size.md) as well, and try the page on a phone.

## Examples

- Barrier: [`fixtures/site/visual/target-size.html`](../../../fixtures/site/visual/target-size.html) (12-pixel pagination links side by side)
- Correct pattern: [`fixtures/site/static/target-size-ok.html`](../../../fixtures/site/static/target-size-ok.html) (the code above)

## Further reading

- [axe-core rule `target-size` on Deque University](https://dequeuniversity.com/rules/axe/4.14/target-size)
- [Understanding SC 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) (W3C)
- Related Clear A11Y rules: [`visual/target-size`](../visual/target-size.md) (the same check in the rendered page) and [`native/target-size`](../native/target-size.md) (iOS and Android apps)
