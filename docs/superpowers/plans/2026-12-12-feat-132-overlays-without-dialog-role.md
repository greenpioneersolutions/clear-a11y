# #132: overlays without `role="dialog"` (lightboxes), P5

Stacked on P6 (#160, `feat/133-142-iframes-and-traps`), which is stacked on #157 and #154.

## Cause (confirmed on the GDS lightbox pages)

1. Nothing ever opens the lightbox. The state explorer (engine-states) only activates controls with `aria-expanded`, `aria-controls`, `aria-haspopup`, `popovertarget`, a `title` or a button role. The GDS trigger is a plain `<a href="#">Open lightbox</a>`, so every lightbox page is scanned in its `default` state only (`pages[0].states = ["default"]`, zero findings on all four pages).
2. Even when a state explorer opens such a panel (a button trigger), `classifyState` calls it a `disclosure`, and engine-keyboard runs its overlay checks (`checkOverlay`) only for overlay kinds, and `findOverlay` only finds `dialog`, `[role=dialog]`, `[aria-modal]`, menus, listboxes and popovers.
3. No check looks at focus leaving an open overlay ("focus is not retained"): the walk marks stops `inOverlay` but nothing reports focus leaving.
4. The lightbox is small: 426 x 112 px, `position: fixed`, 4.7% of a 1280 x 800 viewport, with no backdrop. A "covers most of the viewport" rule would never see it.

## Approach

engine-keyboard probes for overlays by behaviour in the `default` state, after every other check (it reloads the page):

- **Gate (cheap):** the page has a hidden element (not rendered) whose computed `position` is `fixed` or `absolute`, with text or controls, that is not and isn't inside or around a declared overlay (`dialog`, `role=dialog/alertdialog`, `aria-modal`, `role=menu/listbox/tooltip/status/alert/log`, `[popover]`). No such element: no probe, no cost.
- **Triggers:** walk stops only (things a keyboard user can reach), in this order: links whose `href` names a hidden candidate, then the rest in Tab order. Allowed: links whose `href` is `#`, empty or `javascript:` (script-driven controls), links to `#id` of a hidden candidate, `button`s that can't submit (`type=button`, or no form), `input[type=button]`, `[role=button]` that isn't a link elsewhere. Never: anything with `aria-expanded`, `aria-pressed`, `aria-checked`, `popovertarget`, `aria-haspopup` other than `dialog` (disclosure, toggle and popover patterns, where focus correctly stays on the trigger, and the state explorer's job), submit/reset controls, disabled controls, and names that look destructive (same list as engine-states).
- **Probe:** at most 6 triggers per page (`keyboard.maxOverlayProbes`, a sampling cap; `0` turns the probe off). For each: reload, focus the trigger and wait, take the baseline, press Enter (keyboard only, no mouse click), wait 200 ms and two frames, then look for elements that became visible with `position: fixed` or `absolute`.
- **Overlay recognized (pure `isBehaviorOverlay`):** painted on top at its centre, has text or a control, is not a live region or tooltip, doesn't contain the trigger, is not a declared overlay (those are found once, by the state explorer's dialog state), and covers at least **3% of the viewport when `fixed`**, or **50% when `absolute`**.
- **Checks on a recognized overlay:** focus moved in (`overlay-focus-not-moved`), close control reachable (`click-not-focusable`, scoped to the overlay), focus kept inside (new `overlay-focus-not-contained`), Escape (`escape-does-not-close`), focus returned (`focus-not-returned`).
- **Safety:** while probing, a route answers main-frame navigations to another document with `204` and aborts every non-GET request; `window.open` is replaced with a no-op in the page. Each probe starts from a fresh load and the page is reloaded once more when probing ends.
- **Tiers:** every finding about a behaviour-detected overlay is `needs-review` with a question (the page didn't say it's a dialog, and WCAG doesn't require a non-modal panel to take or keep focus), except `click-not-focusable`, which keeps its own classification (`likely` with a click listener). No new `violation`.

### X = 3% (fixed), 50% (absolute)

- Below 3% of 1280 x 800 (30,720 px²) are toasts and snackbars (about 344 x 48 = 1.6%), back-to-top buttons (0.2%) and chat bubbles; those are also usually live regions or have no text.
- A small lightbox or dialog (400 px wide, three lines of text) is 4 to 6%. A threshold at "most of the viewport" would miss every lightbox without a backdrop.
- `absolute` is how dropdowns and in-page popups are placed next to their trigger, so an absolute element counts only when it covers most of the viewport (a backdrop or full-screen layer).

## Files

- `packages/engines/keyboard/src/lib/behavior-overlay.ts` (new, pure): `viewportCoverage`, `isBehaviorOverlay`, `isProbeTrigger`, `orderTriggers`, constants.
- `packages/engines/keyboard/src/lib/behavior-overlay.test.ts` (new).
- `packages/engines/keyboard/src/lib/overlay-probe.ts` (new, browser I/O): in-page `hiddenOverlayCandidates`, `triggerFacts`, `markOverlayBaseline`, `revealedOverlay`, `focusWhere`; `probeOverlays(ctx, walk, options, out)`.
- `packages/engines/keyboard/src/rules/overlay-focus-not-contained.ts` (+ test): rule meta and pure `detectFocusNotContained(steps)`.
- `packages/engines/keyboard/src/rules/overlay-focus-not-moved.ts`: `FocusMovedInput.detected?: boolean`.
- `packages/engines/keyboard/src/lib/overlay.ts`: export `focusInto`, `isOpen`.
- `packages/engines/keyboard/src/lib/engine.ts`: call `probeOverlays` in the default state after `watch.stop()`.
- Fixtures (generator): `keyboard/overlay-without-role.html` (focus not moved, mouse-only close), `keyboard/overlay-focus-not-contained.html`, `keyboard/overlay-focus-not-contained-ok.html` (correct focus handling, plus a fixed toast and a fixed disclosure menu that must not count).
- Docs: `docs/rules/keyboard/overlay-focus-not-contained.md` (new), `overlay-focus-not-moved.md`, `focus-not-returned.md`, `escape-does-not-close.md`, `click-not-focusable.md`, engine README, `docs/DECISIONS.md`.

## Tests

- Unit: coverage maths (clipping to the viewport), thresholds, declared overlays rejected, live regions rejected, trigger eligibility (each exclusion), containment steps (browser UI hop is not an escape; escape only while open).
- Integration: the three new fixtures; `overlay-focus-not-moved.html` (declared dialog) gives no probe finding in `default` and exactly one `overlay-focus-not-moved` in its dialog state; the correct-pattern list stays empty.
- Benchmarks: seeded and external, before (P6 after-run at 272c993e) and after.
