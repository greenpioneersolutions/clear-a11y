---
id: at/state-missing
title: Required widget state missing
engine: engine-at
wcag: [4.1.2]
tier: violation
---

# Required widget state missing

**Rule:** `at/state-missing` · **WCAG:** 4.1.2 · **Tier:** `violation` · **Engine:** `engine-at`

## What it catches

A custom widget that does not expose the state its role needs. Today the engine checks tab lists: when no tab in a visible `role="tablist"` has `aria-selected="true"`, nothing tells assistive technology which tab is active. The active tab is usually shown only with a CSS class. It is reported whether the tabs have no `aria-selected` at all or all have `aria-selected="false"`.

When no tab carries `aria-selected`, Chrome guesses that the tab with keyboard focus is selected ("selection follows focus"). That guess doesn't fix the problem: it follows focus, not the panel on screen, and only Chrome makes it. A screen reader user reading the page without moving focus hears no selected tab, and one who tabs to a tab that isn't active hears it called selected. Once any tab carries `aria-selected`, Chrome stops guessing.

The engine keeps a full required-state table (`required-states.ts`: `aria-checked` for checkbox, switch and checkable menu items, `aria-expanded` for combobox, `aria-valuenow` for slider). Those roles are already reported by axe-core's `aria-required-attr` rule in `engine-static`, so engine-at skips them to avoid duplicate findings.

## Who it affects

Screen reader users hear "Monthly, tab, 1 of 2" and "Yearly, tab, 2 of 2", never "selected", unless Chrome happens to guess from focus. They cannot tell which panel is showing without reading the whole page.

## Tier

`violation`: the attribute values are read straight from the DOM. A tab list always has one active tab, and [WCAG 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) requires that state to be programmatically determinable by the page itself, for all user agents and assistive technologies. A guess one browser makes from keyboard focus isn't the page exposing its state ([technique ARIA5](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA5) sets the state attribute on the component).

A tab with `aria-selected="true"` on the wrong tab (the panel on screen belongs to another tab) is reported by [`widgets/tabs-selected-state`](../widgets/tabs-selected-state.md), which matches tabs to panels and checks the state at load and after each switch.

With the opt-in real screen reader (`"at": { "guidepup": true }`: VoiceOver on macOS or NVDA on Windows, see the [engine-at README](../../../packages/engines/at/README.md#real-screen-reader-guidepup-opt-in)), the engine loads the page again, moves the reader's focus to the tablist's first tab and listens. If the reader doesn't say "selected", the finding's confidence goes up (`confirmedBy`). If it says "selected" while some tab carries `aria-selected`, that is recorded as `contradictedBy`. If no tab carries `aria-selected`, a "selected" is Chrome's guess from the focus the check itself moved there, so it counts as neither (`evidence.data.implicitSelection: true` on the finding). What the reader said is added to the evidence as a line that names the reader. The tier never changes: a `violation` stays a `violation` when contradicted ([ADR 0015](../../adr/0015-real-screen-reader-confirmation.md), Amendment 1), because a real reader's phrasing varies by version and settings.

## How to fix

Mark the active tab and keep it in sync:

```html
<div role="tablist" aria-label="Billing period">
  <button role="tab" aria-selected="true" aria-controls="panel-monthly">Monthly</button>
  <button role="tab" aria-selected="false" aria-controls="panel-yearly" tabindex="-1">
    Yearly
  </button>
</div>
```

When the user switches tabs, set `aria-selected="false"` on the old tab and `"true"` on the new one. See the [APG tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/).

## Examples

- Barrier, no `aria-selected` on any tab: [`fixtures/site/at/state-missing.html`](../../../fixtures/site/at/state-missing.html)
- Barrier, every tab `aria-selected="false"`: [`fixtures/site/at/state-missing-all-false.html`](../../../fixtures/site/at/state-missing-all-false.html)
- Correct pattern: [`fixtures/site/at/state-missing-ok.html`](../../../fixtures/site/at/state-missing-ok.html)
