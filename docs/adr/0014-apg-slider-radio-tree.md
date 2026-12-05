# ADR 0014: Keyboard contracts for sliders, radio groups and tree views

- Status: Accepted
- Date: 2026-12-04

## Context

engine-widgets checks custom ARIA widgets against the keyboard contracts in the ARIA Authoring Practices Guide (APG): tabs, menus, comboboxes, listboxes, dialogs, disclosures and grids. Three common custom widgets were not checked: sliders (`role="slider"`), radio groups (`role="radiogroup"`) and tree views (`role="tree"`). Each one is often built from `div`s with mouse handlers only, or with the role and no key handling, which locks keyboard users out (WCAG 2.1.1) or leaves screen readers announcing a stale value (4.1.2).

The APG describes recommended keys, but not every difference from them is a failure. A radio group where every radio is its own Tab stop is still keyboard operable. A slider without Home and End still works with the arrow keys.

## Decision

1. **Three new contracts in engine-widgets**, detected by role, each with a pure evaluator that unit-tests on plain observations:

   | Rule                           | WCAG         | Checks                                                                                                                            |
   | ------------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
   | `widgets/slider-keyboard`      | 2.1.1, 4.1.2 | In the Tab sequence; Arrow keys, Home and End change `aria-valuenow`; Home and End reach `aria-valuemin`/`aria-valuemax`.         |
   | `widgets/radio-group-keyboard` | 2.1.1, 4.1.2 | Some radio is in the Tab sequence; Arrow keys move focus or the checked radio; the checked state follows what is shown.           |
   | `widgets/tree-keyboard`        | 2.1.1, 4.1.2 | In the Tab sequence; Arrow Down moves between items; Right Arrow (or Enter) opens a collapsed branch and `aria-expanded` follows. |

2. **Tiers follow what is measured.** A widget keyboard users can't reach or operate at all, or whose ARIA state doesn't follow what the keys do on screen, is a `violation`. A widget that works but differs from the APG's recommended keys (radios as separate Tab stops, no Home/End on a slider, Enter but not Right Arrow opening a branch) is `needs-review` with a yes/no question.
3. **Native controls are out of scope.** `<input type="range">` and `<input type="radio">` get their keyboard behavior from the browser, so only elements with an explicit ARIA role are tested.
4. **A click is a cross-check, not a requirement.** For a tree, when no key opens a branch the engine clicks it after a fresh load. If the click opens it, the branch is mouse-only: a `violation` with that as evidence.

## Consequences

- Three more APG patterns are covered. The widgets layer reports them with the keys pressed and the state before and after as evidence.
- Each contract reloads the page state before it runs (`drv.fresh()`), like the existing contracts, so scans with many widgets take longer.
- No Finding schema change and no `packages/core` change.

## Alternatives considered

- **Report every APG deviation as a `violation`.** Rejected: the APG is guidance, not a WCAG requirement. A Tab-only radio group passes 2.1.1, so failing CI on it would cost trust.
- **Test native `<input type="range">` and radios too.** Rejected: the browser provides their keyboard behavior, so failures would point at the browser, not the page.
- **Leave sliders to engine-keyboard.** Rejected: engine-keyboard checks reachability and focus. Whether the arrow keys change the value is a widget contract.
