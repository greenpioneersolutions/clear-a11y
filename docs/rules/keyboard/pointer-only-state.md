---
id: keyboard/pointer-only-state
title: Content only a mouse can open
engine: engine-keyboard
wcag: [2.1.1]
tier: likely
---

# Content only a mouse can open

**Rule:** `keyboard/pointer-only-state` · **WCAG:** 2.1.1 · **Tier:** `likely`, or `needs-review` for tooltips and partial matches · **Engine:** `engine-keyboard` (with `engine-states`, joined by the runner)

## What it catches

A menu, dialog, accordion panel, tab panel, tooltip, disclosure or popover that opens when you click or hover a control, but that the keyboard can't open. Two patterns are common:

- The trigger is a `<div>` or `<span>` with a click listener or a `:hover` rule, and no `tabindex`, so Tab never gets to it. Bootstrap-style `<div data-toggle="dropdown">` menus and navigation labels with hover-only submenus are typical.
- The trigger takes focus, but Enter and Space on it do nothing, because the script listens only to `click`, `mousedown` or `pointerdown` on an element that isn't a native button, or the content shows only on `:hover`.

It also follows paths several steps deep, such as a menu inside a tab panel: a mouse clicks the tab, then the menu's trigger in the panel. The keyboard gets through each step in turn, and the finding names the step where it got stuck.

## Who it affects

Keyboard-only users, switch users and many voice control and screen reader users can't open the content, so they never get to the links, controls or information in it.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard (failures [F54](https://www.w3.org/WAI/WCAG22/Techniques/failures/F54) and [F42](https://www.w3.org/WAI/WCAG22/Techniques/failures/F42)).

- **`likely`** for every state only the pointer opened, apart from the two cases below. Some of these findings are deterministic, and `evidence.data.proven` is `true` for them:
  - the trigger can't take focus, nothing around or inside it can, no other control names the content (`aria-controls`, `href="#id"`, `popovertarget`, `data-target`), and a Tab walk over the whole page never showed the content or landed in it; or
  - the trigger itself takes focus, every key its role expects was pressed, and none of them (nor focus itself) opened the content the pointer opened.

  The others are guesses about the keyboard path: the control around or inside the trigger, the field a label labels, or another control that names the content took focus but the keys did nothing; a key the role expects couldn't be pressed safely (Enter on a link to another page); or the Tab walk stopped at its limit.

  The rule ships at `likely`, so it never fails CI on its own. Promoting the `proven` cases to `violation` is proposed once the benchmark shows their precision on the seeded and external suites is at least 0.95.

- **`needs-review`** when a key changed the page but the check couldn't find the same content open (a partial match), and for tooltips: their text is often already on screen or in the control's accessible description, which a person has to judge.

Paths several steps deep use the same tiers. On an earlier step, a partial match means a key changed the page without showing the next step's trigger. A later step that has no way in is `likely` with `proven: false`, because the Tab walk runs only from a fresh load, where the earlier steps aren't done.

## How to fix

Use a real button to open the content. A native `<button>` is in the Tab order, and the browser turns Enter and Space into a `click`, so the same handler works for the mouse and the keyboard:

```html
<!-- Before: only a mouse can open it -->
<div class="dropdown-toggle" data-toggle="dropdown">Account</div>
<ul class="dropdown-menu" hidden>
  …
</ul>

<!-- After: Tab reaches it, Enter and Space open it -->
<button type="button" aria-expanded="false" aria-controls="account-menu">Account</button>
<ul id="account-menu" hidden>
  …
</ul>
```

Toggle `hidden` and `aria-expanded` together in the `click` handler. If the trigger has to stay a `div` or `span`, give it `tabindex="0"`, a role (`role="button"`) and a `keydown` handler for Enter and Space. For content that opens on hover, also show it on `:focus-within`, or add a disclosure button next to the trigger (see [`keyboard/hover-link-unreachable`](hover-link-unreachable.md)).

## How it's detected

Two engines each do half, and the runner joins them, because engines never import each other:

1. **engine-states** explores the page as usual: it clicks candidate controls (and hovers tooltip triggers) and records each state that opened, with the content it showed and a check that the state is open.
2. **engine-keyboard**, on a fresh load of the page in its default state, takes each state opened by a click or a hover and tries to open it again with keys only:
   - it finds the trigger's keyboard entry point: the trigger itself when Tab stops on it, else the control around it, the first control inside it, or the field its `<label>` labels; with none, up to two other controls that name the content;
   - it moves focus there (some content shows on focus) and presses the keys the entry's role expects ([ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/)): Enter on links, Space on checkboxes and radios, Enter and Space on buttons and other focusable elements, plus Down Arrow when `aria-haspopup` is set. Each key starts from the state before it; a key that changed the page gets a fresh load first.
   - the state counts as reached when engine-states' own check sees it open, within 600 ms of the key.
   - states with no entry point share one Tab walk from the top of the page (at most 150 presses): a Tab stop that shows the content or lands in it counts as reached.

A trigger that is a tab in a tab list is reached the way the [tab pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) expects: focus goes to the tab Tab stops on, then the arrow key along the list moves to the trigger, then Enter and Space are pressed if moving focus didn't already show its panel. If the list doesn't work that way, the state is left to [`widgets/tabs-keyboard`](../widgets/tabs-keyboard.md) and not reported here.

### Paths several steps deep

The explorer records states one step from a fresh load. Before the keyboard check, the runner asks engine-states to look inside those states for controls that open more:

1. On the page as loaded, it counts the controls inside each state's content (buttons, summaries, tabs, toggles, controls that name a popup or the content they control). Only states with at least one are opened, so most pages skip this step.
2. For each of them, on a fresh load, it replays the clicks and hovers that open the state. It then tries up to 4 of the controls that appeared inside the state's content: a click, or a hover then a click when the control names a popup. Tooltips and close buttons ("Close", "Cancel", "Dismiss" and the like) are skipped, as are destructive names, with the same route guard as the explorer.
3. Whatever a control reveals becomes a state whose path is the earlier steps plus this one. States found this way are looked inside in turn, up to the depth cap.

No other engine scans these states: they exist only for this check.

engine-keyboard then replays each path with keys only, from a fresh load, step by step. An earlier step counts as done when the next step's trigger shows (within 600 ms of the key), and the last step when the state opens. A step that is already done when the check gets to it is skipped. The steps before the one being tried are replayed with the same keys after every reload. When a later step has no entry point, the controls that name what it shows are tried, except the earlier steps' own controls (the tab that names the panel the menu sits in already did its job).

### Evidence

Each finding's `evidence.data` holds both paths:

- `pointerPath`: every step the pointer took, in order (`action` and `selector`).
- `keyboardPath`: `stuckAtStep`, the step the keyboard got stuck on, counted from 1. `stepsDone` lists the steps before it: the trigger, how it was reached (`entry`: an entry point or `tablist`), the element that got focus, the keys pressed, and whether focus alone or keys did it. It also holds the stuck step's entry point, keys tried and skipped, whether focus showed it, and how the Tab walk ended.
- `alsoBlocks`: other states whose paths got stuck on the same trigger. Each trigger gets one finding, the one from the shortest path.
- `parity`: the page's "N of M" count of pointer-opened states the keyboard reached.

The runner also logs that count for every page view (`keyboard parity: pointer-opened states the keyboard reached`). It puts the page's full metric in its per-page scan result as `keyboardParity` (`PageKeyboardParity`). The metric holds `mouseReachable` (M), `checked`, `reached` (N), `pointerOnly` and `unjudged`, the same counts for paths of two steps or more under `multiStep`, the longest path (`maxDepth`), and `complete`, which is false when a cap or the time budget left states unchecked. The seeded benchmark prints the sum as one console line. The metric isn't part of the JSON report yet.

Left out, so they are never reported:

- Triggers that are items of composite widgets (menu items, options, tree items, grid cells, radios, and tabs whose list doesn't respond to the arrow keys, Enter or Space as above), sit inside one (tab lists, menubars, menus, trees, grids, listboxes, radio groups, toolbars), or are comboboxes and editable fields. Their keyboard contracts (arrow keys, roving focus) are checked by engine-widgets (for example [`widgets/tabs-keyboard`](../widgets/tabs-keyboard.md) and [`widgets/combobox-keyboard`](../widgets/combobox-keyboard.md)).
- Form states (reached by submitting) and language switches.
- Content that already shows on a fresh load.
- Controls whose keys can't be pressed safely at all (a link to another page with no popup, a submit button, names like "Sign out" or "Accept").

While it runs, as in the overlay probe, requests other than GET and HEAD are aborted, navigations to another document get an empty `204` and `window.open` does nothing. A page that declares its own global `open` function (as some menu buttons do, `function open(index)`) keeps it: only the browser's own `window.open` is replaced, so the page's handlers still work.

A finding on the same trigger as [`keyboard/click-not-focusable`](click-not-focusable.md), [`keyboard/hover-link-unreachable`](hover-link-unreachable.md), [`keyboard/hover-only-content`](hover-only-content.md) or one of engine-widgets' keyboard contracts (custom controls, disclosures, menus, navigation menus, unmarked widgets) is merged with it into one finding: the more severe tier is kept and the other rule is listed in `evidence.data.alsoReportedBy`. On an equal tier the other rule's finding is kept, so this rule never changes an existing finding's tier or id, and the parity check's evidence goes with it in `evidence.data.keyboardParity`.

## Cost and limits

- The check runs once per page view in the default state, when both the `keyboard` and `states` engines are on, and only on pages where the explorer opened something with the pointer.
- At most `keyboard.maxStateParityChecks` states per page (default 10, the same as `states.maxStates`), one-step states first. More are reported as not fully checked for this rule (`incompletePages`, reason `cap`, [ADR 0026](../../adr/0026-run-analytics-v2.md)); `0` turns the check off.
- Paths several steps deep are bounded by two exploration caps. Reaching them isn't reported, the same as `states.maxStates`:
  - `keyboard.maxStateParityDepth` (default 3, at most 5): most pointer steps in one path. `1` keeps one-step states only.
  - `keyboard.maxStateParityPaths` (default 5): most states found past the first step per page. They are looked for only while `maxStateParityChecks` has room after the one-step states, so they never cause its `cap`. `0` turns the search off, which counts as narrowing the run in analytics.
  - The search also tries at most 4 controls inside each opened state.
- Its time budget is a quarter of `timeoutMs`, at most 20 seconds. The search for deeper states gets up to half of that again, before the check starts. When either runs out, the rule is reported as not fully checked for the page (`time-budget`) instead of guessing.
- Not run on recorded flows' steps or in live (Playwright) scans yet.
- The explorer only finds triggers with a hint that they open something (`aria-expanded`, `aria-haspopup`, `aria-controls`, `popovertarget`, a `data-*toggle*` attribute, a tab, a button, a `summary`, a tooltip). Clickable `<div>`s with no such hint are found by [`keyboard/click-not-focusable`](click-not-focusable.md) instead.

## Examples

- Barrier: [`fixtures/site/keyboard/pointer-only-state.html`](../../../fixtures/site/keyboard/pointer-only-state.html) (a hover-only submenu on a `<span>`, a click-only `<div data-toggle="dropdown">` menu)
- Correct pattern: [`fixtures/site/keyboard/pointer-only-state-ok.html`](../../../fixtures/site/keyboard/pointer-only-state-ok.html) (a button-triggered menu, a keyboard-operable disclosure)
- Barrier, two steps deep: [`fixtures/site/keyboard/pointer-only-state-nested.html`](../../../fixtures/site/keyboard/pointer-only-state-nested.html) (a working tab list whose second panel holds a click-only `<div data-toggle="dropdown">` menu)
- Correct pattern, two steps deep: [`fixtures/site/keyboard/pointer-only-state-nested-ok.html`](../../../fixtures/site/keyboard/pointer-only-state-nested-ok.html) (the same tab list, with a disclosure button for the menu)
