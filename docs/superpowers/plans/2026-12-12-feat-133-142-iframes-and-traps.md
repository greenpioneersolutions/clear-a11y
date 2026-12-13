# P6: iframes taken out of the Tab order and the ACT keyboard traps (#133, #142) plan

> **For agentic workers:** per-PR plan under the program plan for #115/#120 (P6, keyboard lane). Stacked on P2 (#157), which is stacked on P1 (#154). Execute in order; each step ends with its tests green.

**Goal:** Report an `<iframe tabindex="-1">` whose document holds content Tab could reach as a deterministic `violation` of 2.1.1 (W3C ACT akn7bn), and catch keyboard traps built from a blur handler that puts focus back a moment later (W3C ACT 80af7b, failed examples 1 and 2), without new noise on ACT's passed examples.

**Architecture:** All in engine-keyboard. A new rule `keyboard/iframe-excluded-from-tab-order` with a pure decision function; the browser reads (main document and each candidate frame through Playwright's `Frame`, so cross-origin frames are read too) live in page scripts and the engine. The trap fix is in the walker (`walker.ts`), the escape check it shares with the trap rule, and the focus measurement (`screenshot.ts`). No `packages/core` or schema change.

## Investigation

Walked the ACT pages and the new seeded fixtures with the walker and the engine.

- **#142 (80af7b failed 1 and 2):** each trapping button has `onblur="setTimeout(() => this.focus(), 10)"`. Two causes, both about timing:
  1. **The escape check reads too soon.** `escapesSet` reads focus straight after each Shift+Tab or Tab. Focus is on the neighbour for 10 ms before the timer puts it back, so the check sees focus outside the loop and calls it a way out. `detectKeyboardTrap` then never fires.
  2. **The walk presses faster than the page.** Without a focus measurement between presses (stops past `focusVisibleMaxStops`, dropped stops, or quick evaluations), the next Tab can come before the 10 ms timer. On failed example 2 the walk reached the third button, which a person never can, so the loop it found (`#2, #3`) was wrong and Shift+Tab from it "escaped". A person presses Tab at most every ~100 ms; the walk should give the page at least a short moment too.
     Side effects of the same timing on the seeded versions: `focus-not-visible` reported `violation`s on the trapping field and its neighbour, because the page moved focus during the screenshot pair (the "unfocused" shot showed focus back on the element, or the "focused" shot showed the other element focused).
- **#133 (akn7bn failed 1):** no rule looked for it. axe's `frame-focusable-content` needs axe running inside the frame, which the static engine doesn't inject, so it never reports. The walk itself just never visits the frame (correct browser behaviour).
- **Found on the way (noise from #157):** on a page whose frames are reachable, `context-change-on-focus` reported a frame as "focus moved". The in-page recorder restarts its log on a Tab `keydown`, but a keydown inside a frame never reaches the top document, so the focus-measurement's own refocus of the frame stayed in the log and was blamed on the next press.

## Steps

1. **Fixtures** (generator), with `fixtures/expected/keyboard/*.json`:
   - `keyboard/keyboard-trap-refocus.html`: a postcode field whose blur handler refocuses it after 10 ms while it is empty. Expected `keyboard/keyboard-trap` on `#postcode`.
   - `keyboard/keyboard-trap-refocus-first.html`: the first and last of three answers refocus themselves on blur; the first is the first control on the page. Expected `keyboard/keyboard-trap` on `#answer-a`.
   - `keyboard/keyboard-trap-refocus-ok.html`: the same field validates 10 ms after blur and only shows a message. Zero findings.
   - `keyboard/iframe-excluded-from-tab-order.html`: a map frame (`srcdoc`) with buttons and links and `tabindex="-1"`. Expected `keyboard/iframe-excluded-from-tab-order` on `#branch-map`.
   - `keyboard/iframe-excluded-from-tab-order-ok.html`: frames with controls and no tabindex or `tabindex="0"`; `tabindex="-1"` frames with text only, with controls that are themselves `tabindex="-1"`, `hidden`, `inert`, and 1x1. Zero findings.
2. **Rule** (generator): `rules/iframe-excluded-from-tab-order.ts`, `violation`, 2.1.1.
   `detectIframeExcluded(input: IframeTabOrderInput): 'violation' | 'unknown' | null` with `{ tabIndex, inert, visible, innerTabbable: number | null, reachedByWalk }`. Null unless the tabindex is negative, the frame isn't inert, is drawn larger than 1x1 and the walk never entered it; `unknown` when the frame's document couldn't be read; `violation` when it holds at least one visible element in its own Tab order.
3. **Page scripts:** `framesOutOfTabOrder()` (main document: frames with a negative tabindex, with inert/visible facts) and `frameTabbable()` (runs in the frame: visible, enabled, `tabIndex >= 0`, not inert; frames inside it don't count). `clearFocusLog()` returns the focused element's selector.
4. **Engine:** `checkFramesOutOfTabOrder` reads candidates, opens each frame with `elementHandle.contentFrame()` and reports. A frame it can't read is reported `incomplete` for the rule (no finding).
5. **Walker:**
   - At least `MIN_PRESS_GAP_MS` (50 ms) between presses; only the time callbacks didn't already use is waited.
   - Once the gap has passed after a press (before `onStop` measures the stop), compare the focused element with the read. When a script moved focus back to a stop the walk already visited, record it (`lateReturn`) and end the walk as a `cycle` (Tab is circling). Focus changes while `onStop` runs are the engine's own and aren't read (review: a menu that focuses its trigger on blur).
   - `escapesSet`: when a press seems to leave the loop, wait `LATE_FOCUS_MS` (100 ms) and read again; focus that came back into the loop is not a way out. Reads use the focus log, so a member that drops focus (F55) is still the place Tab continues from, not a way out (the #157 follow-up). After a press that took focus out of the document, only the element the press started from taking focus back counts as inside.
6. **Focus measurement:** `measureFocusIndicator` returns null without touching focus when the stop no longer has focus before the focused shot, and null when the stop has focus again after the unfocused shot.
7. **Context watch:** `ContextWatch.discard()` empties the press log; the engine calls it after each focus measurement, so the engine's own blur and refocus are never blamed on the next press (keydowns inside frames don't restart the log).
8. **Tests:** rule unit tests; walker unit tests (late return ends the walk in a cycle; press gap); escape check with a late return; engine integration tests on the five fixtures, the correct-pattern list.
9. **Docs:** `docs/rules/keyboard/iframe-excluded-from-tab-order.md`, `docs/rules/keyboard/keyboard-trap.md`, engine README, `docs/DECISIONS.md`.
10. **Benchmarks:** seeded and external against #157's results. Named rows: `act-rules/80af7b/failed-example-1`, `failed-example-2`, `act-rules/akn7bn/failed-example-1`. ACT 80af7b passed examples stay clean (passed example 7 traps forward only; Shift+Tab leaves). GDS `violation` precision: stop on any new GDS false positive.

## Decisions

- **Timing windows:** 50 ms between walk presses, 100 ms to confirm an apparent escape. ACT's definition of focusable allows about a second for focus to come back; we use short windows to keep scans fast and record the limit in the rule page.
- **Cross-origin frames:** Playwright reads them through `Frame`, so they get the same deterministic answer. Only a frame that can't be read at all is skipped and reported `incomplete`.
- **Nested frames:** only frames in the top document are checked; frames inside frames are a follow-up.
