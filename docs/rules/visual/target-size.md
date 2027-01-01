---
id: visual/target-size
title: Target smaller than 24 by 24 CSS px without spacing
engine: engine-visual
wcag: [2.5.8]
tier: violation
---

# Target smaller than 24 by 24 CSS px without spacing

**Rule:** `visual/target-size` · **WCAG:** 2.5.8 · **Tier:** `violation`, or `needs-review` for plain links and buttons at the browser's default size, for possible equivalent controls and for elements found only by a click listener · **Engine:** `engine-visual`

## What it catches

Links, buttons and other controls smaller than 24 × 24 CSS px that are packed so closely together that a 24px circle centered on one touches another target, for example tiny pagination links side by side. Buttons inside web components (open shadow roots) count, and so do small `div` or `span` icons a script made clickable, which are asked about.

## Who it affects

People with hand tremors, limited dexterity or large fingers, and anyone on a touch screen. They hit the wrong target, or have to try several times.

## How it's measured

Targets are `a[href]`, `button`, `input`, `select`, `textarea`, `summary`, `[onclick]` and elements with a button, link, checkbox, radio, tab, menu item, switch or option role, in the page and inside open shadow roots (web components; the selector is `host >>> path`, and the message says the target is inside a web component). Hidden, `aria-hidden`, `inert`, disabled and visually-hidden (1px) targets are skipped. A checkbox or radio whose input is visually hidden (a custom control) is measured through its visible `<label>`: the label is the target, and the finding names the hidden input in `evidence.data.control`.

**Elements with a click listener.** A `<div>` or `<span>` icon that a script made clickable isn't any of those, so its listeners are read too: the Chrome DevTools Protocol (`DOMDebugger.getEventListeners`, over the whole page and its open shadow roots) lists the elements with a `click`, `mousedown`, `pointerdown`, `mouseup` or `pointerup` listener of their own, up to 100 per measurement. One becomes a target when it is drawn, smaller than 24px in either direction, not inside a link, button, control or label (that target is measured instead), and doesn't hold one or a keyboard-focusable element (a listener on a wrapper is usually delegation to what it holds). Listeners on `window`, `document`, `<html>` and `<body>`, and on elements bigger than half the viewport, are delegation and are ignored. These findings are `needs-review` (`evidence.data.reason` `listener-only`, `evidence.data.listenerOnly`), with a question, because a listener doesn't prove the spot does something when clicked. A listener-only element is measured against every target, but it is never the neighbor that makes a link or button fail, and its size never settles an axe finding.

For each target smaller than 24px in either direction:

1. **Exceptions.** Inline targets in a sentence (`display: inline` with surrounding text in the same block) are exempt. Inputs and selects whose size equals the browser's unstyled default (measured in an isolated shadow root) are exempt as user-agent controlled.
2. **The area that takes the click.** When a target fails on its own box, points 2px apart around it, up to 16px out, are tested with `document.elementFromPoint`. Points that land on the target, one of its descendants or (for a checkbox or radio) its label count as the target. Their bounding box is the area that takes the click, when the hits fill at least 75% of it (a round hit area fills about 79%). This finds a `::before`/`::after` hit area and a label that wraps a checkbox. The measurement only ever grows a target: a covered or `pointer-events: none` target keeps its own box. Up to 60 targets per page view are measured this way.
3. **Spacing test.** A 24px-diameter circle centered on the target's click area must not intersect another target's box, nor the circle of another undersized target. Circles that only touch (exactly 24px apart) pass. Targets that contain each other are not compared. The finding names the neighbor the circle touches in `evidence.data.neighbor`, and its screenshot draws the circle.
4. **Equivalent control.** When a link that fails goes to the same address (`href`, not a bare `#fragment` or `javascript:`) as a target that passes, it is exempt: the same function is available through a control that meets the criterion. When a target that fails has the same role and accessible name as a target that passes, the finding is `needs-review` with a question and names that control in `evidence.data.equivalent`, because two buttons named alike can run different scripts. You can also list targets in `visual.targetSizeEquivalent` (CSS selectors): their findings become `needs-review`.
5. **Who set the size (the tier).** A target the page's CSS made small (font size, padding, width, height, display), a custom control and a label drawn as a checkbox are `violation`. A plain link, button or `summary` (text only) drawn at exactly the size the browser gives its text, with no author styles, is `needs-review`: whether the user-agent exception covers it is a judgment call. This is measured by laying out a copy of the element without its `style`, `class` and `id` in a shadow root where no page style sheet applies, with only the font family it inherits, and comparing the two boxes. `evidence.data.authorSized` and `evidence.data.reason` (`measured`, `default-size`, `equivalent-name` or `equivalent-config`) record the decision. An element found only by its click listener is `needs-review` whatever set its size (`listener-only`).

**Naming the CSS and checking the fix.** For each target that fails (up to 30 per page view), the finding names the CSS that sets its size and tries the fix in the page:

- **The rule.** The author declarations that win the cascade for the target's `width`, `height`, `min-*`, `max-*` and `padding` (or, when none is set, its `font-size` and `line-height`) are read through the Chrome DevTools Protocol (`CSS.getMatchedStylesForNode`), with the selector, the style sheet file and line (the page's own `<style>` by its line in the page), and the custom property a value comes from (`width: var(--chip-icon)`). They are in `evidence.data.sizeRules`, and the fix text names them.
- **The suggestion.** The smallest change that makes the box at least 24 × 24 CSS px: `min-width` and `min-height` on the short axes (a minimum size wins over `width`, `height` and `max-*`, whatever rule sets them). With `box-sizing: content-box` the minimum leaves out the padding and border, so the border box is 24px; an inline box also gets `display: inline-block`, because inline boxes ignore a minimum size. It is in `evidence.data.suggestedCss`.
- **The check.** The suggestion is set on the target's style attribute for a moment, with transitions off, every target is measured again, and the style attribute is put back exactly as it was in the same task, so the page never paints the change. `evidence.data.fixCheck` records the new size, whether the target then clears the size or spacing test (`clears`), the targets it would overlap (`overlaps`) and any target that passed before and fails with the change (`newFailures`). Unverified CSS repairs often make things worse, so the fix text says what happened instead of assuming the suggestion works.
- **Spacing instead.** When growing the target where it is placed overlaps another target (a button pinned with `position: absolute` grows toward its neighbor) or doesn't clear, the fix text also gives the spacing that the 24px-circle exception needs: how many whole CSS px further from the neighbor the circle touches the target must be. That is tried by moving the target with the CSS `translate` property and measuring again (`evidence.data.spacingFix`, with its `check`). Inline boxes, which can't be moved that way, get the number without the check.

This is evidence and a better fix text only: the finding's tier never changes because of it.

**One question per page.** A page of plain links at the browser's default size (a GOV.UK page had 26) has one cause and one answer, so the runner asks one question for them per page, state and viewport, not one per link. The finding sits on the first of those links (its screenshot and markup); its message and question give the total, `evidence.data.targetCount` has it too, and `evidence.data.targets` lists the first 20 (selector, size and the neighbor the circle touches). This happens after the merge with axe's finding and the settling below, which match targets one by one, so an axe finding on any of the links is still folded in or resolved first. Targets the page's CSS made small (`violation`) and possible equivalent controls (`needs-review`) stay one finding per target. Engine-visual on its own (its integration tests, `scanLivePage` before the merge) still reports one finding per link.

**Phone width.** Many small-target problems only show on a phone, where layouts shrink or pack their controls. Set `visual.targetSizeNarrow: true` to measure the default state again at 375 × 812 CSS px. Findings from that pass say so in their message and carry `evidence.data.viewportWidth`. It is off by default until its cost is benchmarked, and pages already scanned at 480px wide or less skip it.

axe-core's `target-size` (reported as [`static/target-size`](../static/target-size.md)) checks the same thing on each element's own box, and both findings use the shared selector helper. This rule settles the pair ([ADR 0034](../../adr/0034-settling-rules.md)): when both flag the same target in the same page state and viewport, the runner keeps **one** finding, this rule's, with this rule's tier, and merges axe's evidence in (`evidence.data.alsoReportedBy` names it). When this rule measured a target whose own box is small and cleared it (by its click area, an exception, spacing or a link to the same address), it records a verified pass, and an axe finding on that target is resolved: it moves to the scan result's `resolved` list with the pass that settled it. See also [ADR 0005](../../adr/0005-overlapping-rules.md).

**Limits.** Targets inside frames and closed shadow roots aren't measured. A click listener on a parent that handles clicks on its children (delegation, as most frameworks attach them) doesn't make the children targets: only a listener on the element itself counts. A target whose click area is irregular (not close to a rectangle) is judged by its own box. Spacing the author set (a tight `gap` or line height between default-size links) doesn't make a default-size link `violation`; a person answers the question.

## How to fix

Make targets at least 24 × 24 CSS px (padding counts), or space them out. Each finding's fix names the rule that sets the size and says whether the suggested change, tried in the page, made the target big enough without overlapping another target. An icon that does something should be a `<button>` (or a link), not a `<div>` with a click listener: then it also works with a keyboard and a screen reader.

```css
.pager a {
  display: inline-block;
  min-width: 24px;
  min-height: 24px;
  padding: 4px;
}
/* or keep 16px icons with enough gap */
.toolbar {
  display: flex;
  gap: 12px;
}
```

## WCAG

[SC 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) (AA, new in WCAG 2.2), with its spacing, equivalent, inline, user-agent control and essential exceptions.

## Examples

- Barrier: [`fixtures/site/visual/target-size.html`](../../../fixtures/site/visual/target-size.html) (12px pagination links packed together)
- Barrier: [`target-size-custom-checkbox.html`](../../../fixtures/site/visual/target-size-custom-checkbox.html) (custom checkboxes drawn by 16px labels), [`target-size-carousel-dots.html`](../../../fixtures/site/visual/target-size-carousel-dots.html), [`target-size-star-rating.html`](../../../fixtures/site/visual/target-size-star-rating.html), [`target-size-toast-close.html`](../../../fixtures/site/visual/target-size-toast-close.html), [`target-size-sort-icons.html`](../../../fixtures/site/visual/target-size-sort-icons.html), [`target-size-click-listeners.html`](../../../fixtures/site/visual/target-size-click-listeners.html) (16px zoom buttons inside a web component's open shadow root; its 14px clickable `div` icons are `needs-review`)
- Barrier with a checked fix: [`target-size-chips.html`](../../../fixtures/site/visual/target-size-chips.html) (14px remove buttons sized by the custom property `--chip-icon` in a linked style sheet; the fix names that rule and file line, and `min-width`/`min-height` of 24px, tried in the page, overlapped no other target), [`target-size-card-corner.html`](../../../fixtures/site/visual/target-size-card-corner.html) (two 14px buttons pinned 4px apart in a card's corner; growing the remove button where it is pinned would overlap the favourite button, so the fix gives the 6px of spacing that, tried in the page, clears the spacing test)
- Barrier at a phone width (with `visual.targetSizeNarrow`; covered by the integration tests, not scored by the benchmark while the option is off by default): [`target-size-phone-toolbar.html`](../../../fixtures/site/visual/target-size-phone-toolbar.html)
- `needs-review`: [`target-size-default-links.html`](../../../fixtures/site/visual/target-size-default-links.html) (plain links at the browser's default size, stacked in a list)
- Correct patterns: [`target-size-ok.html`](../../../fixtures/site/visual/target-size-ok.html) (spacing: 16px icons, 12px apart), [`target-size-inline-link-ok.html`](../../../fixtures/site/visual/target-size-inline-link-ok.html) (inline: links in a sentence), [`target-size-user-agent-ok.html`](../../../fixtures/site/visual/target-size-user-agent-ok.html) (user agent: browser-default checkboxes), [`target-size-equivalent-ok.html`](../../../fixtures/site/visual/target-size-equivalent-ok.html) (equivalent: tiny arrows and large links to the same pages), [`target-size-hit-area-ok.html`](../../../fixtures/site/visual/target-size-hit-area-ok.html) (a 16px clear button with a 28px `::after` hit area), [`target-size-label-ok.html`](../../../fixtures/site/visual/target-size-label-ok.html) (checkboxes inside tall labels), [`target-size-click-listeners-ok.html`](../../../fixtures/site/visual/target-size-click-listeners-ok.html) (28px buttons with one delegated listener on their row, and 28px buttons in a web component), [`target-size-chips-ok.html`](../../../fixtures/site/visual/target-size-chips-ok.html) (the chips with the token set to 24px), [`target-size-card-corner-ok.html`](../../../fixtures/site/visual/target-size-card-corner-ok.html) (24px corner buttons 8px apart)
