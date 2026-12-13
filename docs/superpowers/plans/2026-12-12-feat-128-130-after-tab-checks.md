# P2: after-Tab checks (#128, #130) plan

> **For agentic workers:** per-PR plan under the program plan for #115/#120 (P2, keyboard lane). Stacked on P1 (#154). Execute in order; each step ends with its tests green.

**Goal:** The keyboard walk notices what happens a moment after each Tab press. When a script removes focus from the element Tab just reached (failure F55), the engine reports it as a deterministic `violation` (2.4.7, 3.2.1, and 2.1.1 for controls) and the walk carries on to the rest of the page. The change-of-context recorder (3.2.1) sees the element a focus handler moved focus away from.

**Architecture:** All in engine-keyboard. The walker reads the focused element once per press, after one macrotask, through `describeActive` with a small in-page focus log. The decision about what to report is a pure function in the new rule `rules/focus-removed.ts`. No `packages/core` or schema change.

## Investigation

Walked `w3c-bad/before/home.html` with the walker and ran the engine on all four BAD "before" pages and the GDS "Focus not visible" page.

- **BAD, #128 (3.2.1) and #130 (F55):** the only focus handlers on the BAD "before" pages are `onfocus="blur()"` on the four menu image links and on the news, "Read more" and "Click here" links. The `select` with `onchange` is 3.2.2 (already matched). So the 3.2.1 failure W3C lists on these pages is F55. Two causes:
  1. **The recorder never saw the focus.** It listens for `focusin`. When a `focus` handler moves focus away, Chromium doesn't fire `focusin` for that element, so the press log had no focused element and `detectContextChangeOnFocus` returned null ("Tab left the document"). The same gap hides a `focus` handler that moves focus to another element synchronously (the log only had the new element, which looked like a normal stop).
  2. **The walk ended there.** After the `blur()`, nothing has focus, which the walker read as "focus left the document": end `wrapped`, 14 stops in, as if the whole Tab order had been seen. The browser keeps the sequential focus starting point on the blurred link, so the next Tab moves on; the walk didn't press it.
- **GDS "Focus not visible":** not F55. Its button swaps a 2px black border for a 1px border plus a 1px black outline, so the box looks the same focused and unfocused, but the text moves by a pixel. The pixel comparison counts the moved text as a visible change. Out of scope here (it needs a "the change is only a shift" measure); left as a follow-up.

## Steps

1. **Fixtures** (generators), with `fixtures/expected/keyboard/*.json`:
   - `keyboard/focus-removed.html`: two header links with `onfocus="this.blur()"` and a button whose focus listener blurs it in `setTimeout(0)`, then a normal link. Expected `keyboard/focus-removed` on the three, `violation`.
   - `keyboard/focus-removed-ok.html`: a restyled focus indicator instead of a removed one, a focus handler that only highlights a box, and the mouse-only `mousedown` + `preventDefault` trick. Zero findings.
   - `keyboard/context-change-on-focus-moved.html`: a Country field whose `focus` handler moves focus to Postcode. Expected `keyboard/context-change-on-focus` on `#country`.
   - `keyboard/context-change-on-focus-moved-ok.html`: a wrapper whose `focus` handler hands focus to its own search field, and a web component whose host does the same with its shadow root. Zero findings.
   - `keyboard/modal-focus-listener-trap-ok.html`: a modal open on load whose capture-phase `focus` listener brings focus back inside. Zero findings.
2. **Pure function** in `rules/focus-removed.ts`, unit tested first:
   `detectFocusRemoved(input: FocusRemovedInput): FocusRemovedResult | null`, with `FocusRemovedInput = { dropped, visible, tiny, role, tag }` and `FocusRemovedResult = { wcag: string[]; control: boolean }`. Null unless `dropped`; null for hidden or tiny elements (a sentinel, or an element that hid itself, isn't F55). Controls (links, buttons, form fields, ARIA widget roles) add 2.1.1.
3. **Page scripts:** `installFocusLog()` records the first and last element that received `focus` since `clearFocusLog()`, which the walker calls right before each press (a capture listener on `window`, so it runs before handlers on the element or the document). `describeActive` also takes `{ overlay, settle, lastFocused }`: `settle` waits one macrotask first; `lastFocused` describes the logged element, marked `dropped`, when nothing has focus.
4. **Walker:** install the log, read each press with `settle` and `lastFocused`. A dropped element becomes a stop with `dropped: true` and the walk continues; `onStop` isn't called for it (it never kept focus, so there is nothing to measure). The frame and built-in-controls loops read the same way.
5. **Context watch:** also record `focus` (capture on `window`), not only `focusin`. `detectContextChangeOnFocus` no longer returns `focus-removed`; F55 belongs to `keyboard/focus-removed`. Two patterns `focusin` used to hide must stay quiet: a web component host handing focus to its shadow root (relation checked across shadow roots), and a capture-phase `focus` trap bringing focus back into an open modal (`finalHeldByModal`). Correct-pattern pages for both.
6. **Engine:** `reportFocusRemoved` reports each dropped stop that `detectFocusRemoved` accepts. `reportObscured` skips dropped stops.
7. **Tests:** walker unit tests (a dropped stop continues the walk, a stale log ends it), rule unit tests, context-change unit tests, engine integration tests on the four fixtures.
8. **Docs:** `docs/rules/keyboard/focus-removed.md`; update `docs/rules/keyboard/context-change-on-focus.md` and `focus-not-visible.md`.
9. **Benchmarks:** seeded and external against #154's results. Named rows: `w3c-bad/before-*/2.4.7`, `w3c-bad/before-*/2.1.1`, `w3c-bad/before-*/3.2.1`, `alphagov/colour-and-contrast-focus-not-visible`. Check GDS `violation` precision (stop if a new GDS false positive appears).

## Decisions

- **One owner for F55:** `keyboard/focus-removed`, with all three criteria W3C lists for F55. `context-change-on-focus` stops reporting removed focus, and `focus-not-visible` never sees a dropped stop because it isn't measured. One finding per element.
- **`violation` only for focus that falls back to the page** (nothing focused) on a visible element that is still there. Focus moved to another element stays `context-change-on-focus` (`likely`): focus traps and composite widgets move focus on purpose.
- **2.1.1 for controls only:** once focus is gone, Enter and Space have nothing to act on. A focusable element with no function adds only 2.4.7 and 3.2.1.
- **"A tick later" is one macrotask** (`setTimeout(0)`), so deferred `blur()` is caught. Longer timers aren't.
