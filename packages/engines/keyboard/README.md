# @clear-a11y/engine-keyboard

Keyboard-only testing for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). It tests a page the way an auditor does with only a keyboard: it walks the real Tab order and compares it with the visual reading order, checks that focus is visible and never hidden or removed by script, detects keyboard traps, mouse-only controls and frames taken out of the Tab order, checks focus moving into, staying in and returning from overlays (including panels without a dialog role, found by what they do), verifies the ways past repeated blocks (skip links in English and seven other languages, controls that hide the menu, content placed first, a `main` landmark after the menu), and notices when merely focusing an element changes the context (navigation, a new window, a dialog, focus moved away). Every finding carries the focus path as evidence.

Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-keyboard
```

## Usage

```ts
import { createKeyboardEngine } from '@clear-a11y/engine-keyboard';

const engine = createKeyboardEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

The focus walk is reusable on its own (the AI focus-order judge consumes it):

```ts
import { walkFocus, toFocusStop } from '@clear-a11y/engine-keyboard';

const walk = await walkFocus(page, { maxStops: 150 });
const focusPath = walk.stops.map((s) => toFocusStop(s)); // FocusStop[] for evidence.focusPath
```

A stop with `dropped: true` received focus from Tab and lost it straight away to a script (nothing had focus one tick later). The walk keeps going after it, as the browser does.

Each stop also lists, in `nest`, the list items (`li`, `role="listitem"`, `role="treeitem"`) and `<details>` elements that hold it, outermost first. The order check uses it to tell Tab returning from a sub-menu to the next menu item (structure) from a real backward jump (`isReturnFromNested`).

Presses are at least 50 ms apart (`pressGapMs`), as a person's would be, so a page's deferred focus code runs before the next press. When a script puts focus back on an earlier stop a moment after a press (a `blur` handler that refocuses its element), the walk ends as a `cycle` and `walk.lateReturn` says which stop took focus back.

The walk follows focus into open shadow roots (web components). A stop inside one is named from the host down, with `>>>` between the host's selector and the path inside its shadow root, for example `body > main > qty-stepper:nth-of-type(2) >>> button:nth-of-type(1)`. This is the notation engine-static uses for axe targets. Each instance of a component therefore has its own stops, and the walk only ends as a cycle when the same element really comes round again. Stops in the light DOM keep their usual selectors. In-page code can turn a stop selector back into its element with `window.__clearA11y.query(selector)` (`@clear-a11y/browser`); evidence screenshots resolve them through Playwright, which reads open shadow roots.

## Rules

| Rule                                                                                                          | WCAG                  | Tier                              |
| ------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------- |
| [`keyboard/focus-order-backward`](../../../docs/rules/keyboard/focus-order-backward.md)                       | 2.4.3                 | likely                            |
| [`keyboard/focus-not-visible`](../../../docs/rules/keyboard/focus-not-visible.md)                             | 2.4.7                 | violation / likely / needs-review |
| [`keyboard/focus-not-visible-forced-colors`](../../../docs/rules/keyboard/focus-not-visible-forced-colors.md) | 2.4.7 (forced colors) | needs-review                      |
| [`keyboard/focus-obscured`](../../../docs/rules/keyboard/focus-obscured.md)                                   | 2.4.11                | violation                         |
| [`keyboard/focus-removed`](../../../docs/rules/keyboard/focus-removed.md)                                     | 2.4.7, 3.2.1, 2.1.1   | violation                         |
| [`keyboard/keyboard-trap`](../../../docs/rules/keyboard/keyboard-trap.md)                                     | 2.1.2                 | violation / needs-review          |
| [`keyboard/click-not-focusable`](../../../docs/rules/keyboard/click-not-focusable.md)                         | 2.1.1                 | likely / needs-review             |
| [`keyboard/iframe-excluded-from-tab-order`](../../../docs/rules/keyboard/iframe-excluded-from-tab-order.md)   | 2.1.1                 | violation                         |
| [`keyboard/hover-link-unreachable`](../../../docs/rules/keyboard/hover-link-unreachable.md)                   | 2.1.1                 | likely (with engine-states)       |
| [`keyboard/hover-only-content`](../../../docs/rules/keyboard/hover-only-content.md)                           | 2.1.1                 | likely / needs-review             |
| [`keyboard/double-click-only`](../../../docs/rules/keyboard/double-click-only.md)                             | 2.1.1                 | likely / needs-review             |
| [`keyboard/escape-does-not-close`](../../../docs/rules/keyboard/escape-does-not-close.md)                     | 2.1.1                 | needs-review (overlay state)      |
| [`keyboard/focus-not-returned`](../../../docs/rules/keyboard/focus-not-returned.md)                           | 2.4.3                 | likely (overlay state)            |
| [`keyboard/overlay-focus-not-moved`](../../../docs/rules/keyboard/overlay-focus-not-moved.md)                 | 2.4.3                 | likely (dialog state)             |
| [`keyboard/overlay-focus-not-contained`](../../../docs/rules/keyboard/overlay-focus-not-contained.md)         | 2.4.3                 | likely / needs-review             |
| [`keyboard/focus-invisible-run`](../../../docs/rules/keyboard/focus-invisible-run.md)                         | 2.4.3                 | likely                            |
| [`keyboard/focus-order-opened-content`](../../../docs/rules/keyboard/focus-order-opened-content.md)           | 2.4.3                 | likely / needs-review (state)     |
| [`keyboard/skip-link-broken`](../../../docs/rules/keyboard/skip-link-broken.md)                               | 2.4.1                 | violation                         |
| [`keyboard/skip-link-missing`](../../../docs/rules/keyboard/skip-link-missing.md)                             | 2.4.1                 | needs-review                      |
| [`keyboard/skip-link-late`](../../../docs/rules/keyboard/skip-link-late.md)                                   | 2.4.1                 | needs-review                      |
| [`keyboard/context-change-on-focus`](../../../docs/rules/keyboard/context-change-on-focus.md)                 | 3.2.1                 | violation / likely                |
| [`keyboard/window-opened-on-load`](../../../docs/rules/keyboard/window-opened-on-load.md)                     | 3.2.1                 | likely                            |

Overlay rules run when the runner hands over an overlay state from the state explorer (`ctx.stateMeta.kind` of `modal`, `dialog`, `alertdialog`, `menu`, `popover` or `overlay`, with `triggerSelector` and `replay`). A `menu`, `popover` or `overlay` state counts only when its content is drawn over the page: a dialog, `aria-modal`, `role=menu` or `role=listbox`, an open popover, content positioned `absolute` or `fixed` (itself or a box around it that doesn't also hold the trigger), or content painted over other page content. A list of links a button shows in the page flow (the APG disclosure navigation) is not an overlay, so it gets the ordinary walk and no Escape question. After the Escape and focus-return checks the engine reloads the page and replays the state for the Tab walk; when the replay fails twice, the walk-based checks for that state are reported as `incomplete` instead of running on a page that is no longer in the state. In the default state the engine also probes for panels without a dialog role (#132): when the page holds a hidden `position: fixed` element (or a hidden page-level `absolute` one), it presses Enter on up to `maxOverlayProbes` script-driven triggers, each on a fresh load, and runs the overlay checks on content that appears on top of the page (`fixed` and at least 3% of the viewport, or `absolute` and at least 50%). Those findings are `needs-review`, except `click-not-focusable`. While probing, requests other than GET and HEAD are aborted, navigations to another document get an empty `204` and `window.open` does nothing; afterwards cookies and storage are put back and the page is reloaded. The [`overlay-focus-not-moved`](../../../docs/rules/keyboard/overlay-focus-not-moved.md#how-its-detected) page has the details.

Backward focus jumps name their cause when the page sets one (`evidence.data.cause`: a positive `tabindex`, CSS `order`, a reversed flex container, grid placement, absolute positioning or a float), read from the two stops and their containers up to the element that holds both. Each stop is read in its own direction, so right-to-left rows are checked from the right.

In `menu`, `popover`, `disclosure` and `accordion` states, before the other checks, the engine checks that the content the state opened comes next in the Tab order (F85): when the trigger says it opens something (`aria-expanded="true"`, `aria-controls`, `aria-haspopup`, `popovertarget`) and the page left focus outside the content, it focuses the trigger, presses Tab up to 12 times and counts the stops before focus gets there. The content is what the trigger names (`aria-controls`, `popovertarget`), else the state explorer's revealed content (`stateMeta.contentSelectors`, set by the runner). When the presses went past the first stop, the state is replayed before the other checks. The [`focus-order-opened-content`](../../../docs/rules/keyboard/focus-order-opened-content.md#how-its-detected) page has the details.

Changes of context on focus (3.2.1, #231) are read during the walk: navigations, new windows (`window.open()` and Playwright's `popup` event), history API route changes, submits, modals and moved focus. A navigation or new window made while the focus event is handled is reported from the walk. A route change, a popup, or a navigation or new window made outside the focus event within 300 ms of a press (`SETTLE_MS`) is confirmed after the walk. The engine first waits with nothing newly focused, to learn the page's own timers, then focuses each candidate by script, without scrolling, and watches for 600 ms (up to 6 per page view; more are reported as `cap`). The address the walk started on is put back afterwards. In the default state, as the last check, the page is loaded once more with a `window.open()` recorder installed before its scripts, and windows it asks for while loading are reported as `keyboard/window-opened-on-load` (F52). The check needs 15% of the page time limit left, or it is reported as `time-budget`.

Bypass blocks (2.4.1) are checked in the default state. The engine follows skip controls from the top, measures the block of navigation stops left in front of the content, and counts a `main` landmark only when it starts after that block. When a control before the block looks like it hides it (SCR28), the engine presses it after its other checks, while navigations are still held, lists the Tab stops, then puts back cookies and storage and reloads the page. Each mechanism it operated and saw work (`skip-link`, `content-first`, `toggle`) is recorded as a page-level pass ([ADR 0003](../../../docs/adr/0003-engine-pass-records.md), Amendment 2), and findings and passes carry the Tab presses needed to reach the content. The [`skip-link-missing`](../../../docs/rules/keyboard/skip-link-missing.md#how-its-detected) page has the details.

Mouse-only behaviour the listener read can't see (#193) is tried in the default state, after the overlay probe, within 75% of the page time limit:

- **Delegated click handlers** (F54). The source of every click and double-click listener (up to 200) is read through the DevTools protocol, and the selectors it tests targets with (`closest('.thumb')`, `matches(...)`, `classList.contains(...)`) are resolved under the listener's element. Matching elements that can't take focus become `click-not-focusable` candidates. They, and elements with only a pointer cursor, are clicked on a fresh load (up to `maxPointerProbes` in all, delegated ones first): a click that changes the page makes the finding `likely`; a delegated match is reported only then (a "click outside closes the menu" handler also tests selectors); a pointer cursor keeps its question.
- **Double-click handlers** (`keyboard/double-click-only`). Elements with their own `dblclick` listener or `ondblclick`, and those a delegated one tests for, are double-clicked on a fresh load. When that changes the page, Enter, F2 and Space are pressed on the element (or the control around it) and Enter on up to three buttons near it, each on a fresh load, until one leaves the page as the double-click did.
- **Content shown only on hover** (`keyboard/hover-only-content`). Up to `maxHoverContentProbes` triggers from the shared discovery in `@clear-a11y/browser` (stylesheet `:hover` rules, `aria-describedby` pointing at hidden content, tooltip data attributes) are hovered with the real pointer, from up to three times as many candidates (at most 40): copies of one component (same tag, classes, attribute names, role, parent and source) are hovered twice, and the rest of that shape is skipped when neither gave a finding, so the probes reach triggers that look different. Waits for the content to go away after the pointer leaves, and to show on focus, end as soon as it does. Text that appears, holds no link or control and goes away when the pointer leaves is checked from the keyboard: focus moves to the trigger, the control around or inside it, or the field its `<label>` labels (Shift+Tab, then Tab back, so `:focus-visible` rules apply), and the same text must show.

Clicks and key presses run under the overlay probe's guard (no requests other than GET and HEAD, navigations away answered with `204` and counted as a change, `window.open` stubbed and counted, destructive and setting names never pressed, cookies and storage put back, page reloaded). A page that keeps changing on its own between two snapshots is not judged. Hovering only moves the pointer and focus.

**Focus visible (2.4.7).** Stops are grouped by focus style: tag, role, classes, the parent's tag and classes, and the computed outline, box shadow, border, colors and text decoration of the element and its `::before` and `::after` while it has focus, plus the region it sits in. The first two stops of each style are measured. When both show a visible indicator, the rest of that style is skipped. A style that failed or gave mixed results keeps being measured while more than a reserve of `focusVisibleMaxStops` is left (a fifth of it, at most 20), so a style first seen in the footer still gets measured. Stops that share a style, a tier and a kind of failure are one finding, listed in `evidence.data.sameStyle`; `evidence.data.unmeasuredStops` counts the stops skipped (`sameStyle`, `budget`). The screenshot shows the crop without focus, with focus, and the changed pixels in red (`evidence.data.screenshotFocusPanels`), and `evidence.data.focusStyleRules` lists the author CSS rules behind a failing style, read through the DevTools protocol with `:focus` and `:focus-visible` forced (selector, declarations, stylesheet and line). When a stop inside a composite widget (tabs, menu, menubar, listbox, tree, grid, toolbar, radio group, or an element with `aria-activedescendant`, such as a combobox) shows its own indicator, the engine presses the widget's forward arrow key twice and compares the item the first press moved to (focused, or named by `aria-activedescendant`) before and after the second press, then presses the back arrow twice and puts focus back. Up to `focusVisibleMaxWidgets` widgets per page state; one finding per widget, `likely` or `needs-review`. A stop whose indicator showed but draws no outline and has a box shadow or a background color (on itself or its `::before`/`::after`) is measured once more with `forced-colors: active` emulated, one stop per style and up to `focusVisibleForcedColorsMaxStops` styles per page state; when nothing changes there, `keyboard/focus-not-visible-forced-colors` asks a reviewer (`needs-review`). The [`focus-not-visible`](../../../docs/rules/keyboard/focus-not-visible.md#how-its-detected) page has the details.

**Scrolling boxes.** For each Tab stop that is a scrolling box with no `tabindex` (recent Chromium and Firefox put such boxes in the Tab order themselves; Safari doesn't), the engine presses Down Arrow (Right Arrow for sideways boxes) and, when the box scrolled, records a `keyboard/scroll-region-reached` pass. The runner uses it to turn axe's `static/scrollable-region-focusable` `violation` on that box into `needs-review` (the result depends on the browser); the pass never resolves a finding on its own. See the [rule page](../../../docs/rules/static/scrollable-region-focusable.md#how-clear-a11y-settles-it).

`keyboard/hover-link-unreachable` is not part of `run(ctx)`: it needs links that engine-states saw appear on hover, so the runner joins the two engines ([decision](../../../docs/decisions/2026-12-19-shared-hover-trigger-discovery.md)). This package exports the keyboard half, `checkHoverLinks(ctx, menus)`: from each trigger it presses Tab, then Enter, Space, Down Arrow and Right Arrow (Enter and Space only where they can't leave the page, submit a form or press a destructive or setting control), each followed by Tab presses, and reports the links focus never reached. While it runs, the same request guard as the overlay probe is in place.

## Options

`config.keyboard` (validated with zod, all optional):

| Option                             | Default | Meaning                                                                                                           |
| ---------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `maxStops`                         | 150     | Most Tab presses in one walk. Reaching it is reported.                                                            |
| `focusVisibleMaxStops`             | 100     | Stops whose focus indicator is checked with screenshots.                                                          |
| `focusVisibleMaxWidgets`           | 4       | Widgets per page state whose arrow-key focus is checked. `0` turns it off.                                        |
| `focusVisibleForcedColorsMaxStops` | 8       | Focus styles per page state measured again with forced colors emulated. Passing it is reported. `0` turns it off. |
| `maxFindingsPerRule`               | 10      | Findings per rule per page state.                                                                                 |
| `focusCropPadding`                 | 8       | CSS px around the element in focus-indicator crops.                                                               |
| `maxClickCandidates`               | 300     | Mouse-only candidates inspected. Passing it is reported.                                                          |
| `maxOverlayProbes`                 | 6       | Triggers pressed per page to find overlays without a dialog role. `0` turns it off.                               |
| `maxPointerProbes`                 | 6       | Elements clicked or double-clicked per page to see what they do. `0` turns it off.                                |
| `maxHoverContentProbes`            | 8       | Triggers hovered per page to find content shown only on hover. `0` turns it off.                                  |

When `maxFindingsPerRule` drops a finding, the scan report lists the page view and rule in `incompletePages` (reason `cap`), so diffs and retests don't call the dropped finding fixed.

`maxStops` is a read cap: the walk is meant to see the whole Tab order. When a walk uses all `maxStops` presses without focus leaving the page or a stop repeating, the stops after the limit go unchecked, so the engine lists that page view in `incompletePages` with reason `cap` and no rule id. The same entry (`cap`) is written when the walk spends more than 50 presses inside one iframe it can't look into, because the stops after the iframe went unvisited. Tab steps inside a media player's or date input's own controls are followed (up to 20 presses on one element), so they don't end the walk. Those presses don't count toward `maxStops`, and the 3.2.1 check doesn't see them. The trap probe doesn't count them either. A walk that ends because a stop repeated (a Tab cycle) is listed with reason `incomplete` and no rule id when the cycle left tabbable elements unvisited. It is not listed when the cycle was the whole Tab order (every tabbable element outside shadow DOM is among the walk's stops, compared by selector, with one radio standing for its named group, and no shadow root on the page holds a tabbable element), or when the state is a dialog and every stop of the cycle is inside it, because a dialog keeps focus inside on purpose. A cycle that traps focus is reported as `keyboard/keyboard-trap` and also listed, since the stops after it went unvisited. That entry covers every keyboard finding on the page view. In run analytics it makes the run `partial` and leaves the page view out of the page hashes. Raise `maxStops` to trade that back. A frame or cycle end can't be traded back with an option: a page that traps focus, a widget that keeps Tab (even one with a documented exit, such as a code editor), or an iframe with more than 50 Tab stops leaves the page view partial. `maxClickCandidates` is a read cap too. Only elements that could be click-not-focusable findings count toward it (links, buttons, `tabindex` elements and anything inside or around them never do). When such elements were left unread past the limit, the page view is listed with reason `cap` for `keyboard/click-not-focusable` only, at the same cost; a page that exactly fills it is not. When the click-candidate read fails, the page view is listed with reason `incomplete` for `keyboard/click-not-focusable`. The same happens when only the DevTools read of click listeners fails: listener-only elements (no `onclick`, no pointer cursor) went unexamined, so their findings can't look fixed, while the `onclick` and pointer-cursor findings are still reported. `focusVisibleMaxStops` is a sampling cap: reaching it is not reported (ADR 0026, decision 51). `focusVisibleForcedColorsMaxStops` is a read cap: when more focus styles needed the forced colors check, the page view is listed with reason `cap` for `keyboard/focus-not-visible-forced-colors`, and with reason `incomplete` for that rule when the browser didn't apply the emulation. So are `focusVisibleMaxWidgets`, `maxOverlayProbes`, `maxPointerProbes` and `maxHoverContentProbes`; setting one to `0` turns a default check off, so the run counts as narrowed to engines. When the hover or double-click probes run out of their share of the page time limit, the page view is listed with reason `time-budget` for `keyboard/hover-only-content` or `keyboard/double-click-only`, and a failed read of the click and double-click listeners' sources with reason `incomplete` for `keyboard/double-click-only`.

## Development

```sh
pnpm nx test @clear-a11y/engine-keyboard              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-keyboard  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=keyboard --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/keyboard
