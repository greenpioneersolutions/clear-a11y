# @clear-a11y/engine-visual

Measures what low-vision and mobile users see: reflow, text resize, text spacing, real-pixel contrast, target size, content on hover or focus, orientation locks, and moving content without a pause control. Results come from rendered geometry and pixels in a real browser, not from guesses based on markup.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-visual
```

## Usage

```ts
import { createVisualEngine } from '@clear-a11y/engine-visual';

const engine = createVisualEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

The engine changes the viewport, injects styles and moves the mouse, so it keeps the default `mutatesPage` (the runner gives it a fresh page load). Every check restores what it changed. The motion check (2.2.2) watches the page for a few seconds on a second page of the same browser context, with `prefers-reduced-motion: no-preference` and then `reduce`, in parallel with the other checks; it closes that page when it is done. When no visible pause control stops the motion, it reloads that page up to three times to try a setting for how often the content updates, or a pause control behind a same-page "Settings"-style opener, and counts them only when the motion measurably stops or slows (it never presses submit, delete, sign-out or similar controls). The animated-image check (2.2.2) runs last: it downloads the image files the page shows through the browser context and reads their frame headers (`readImageAnimation`), and it may click a pause control.

## Rules

| Rule                                   | WCAG          | Tier                                    | Measures                                                                        |
| -------------------------------------- | ------------- | --------------------------------------- | ------------------------------------------------------------------------------- |
| `visual/reflow-horizontal-scroll`      | 1.4.10        | violation                               | Page scrolls sideways at 320 × 256 CSS px; reports root causes                  |
| `visual/reflow-two-dimensional`        | 1.4.10        | needs-review                            | Sideways-scrolling regions that aren't tables, code, maps, media                |
| `visual/reflow-clipped`                | 1.4.10        | violation / needs-review (truncation)   | Text cut off by fixed-size boxes at 320 CSS px wide                             |
| `visual/reflow-content-lost`           | 1.4.10        | likely / needs-review                   | Links, buttons and fields gone at 320 px with nothing leading there             |
| `visual/reflow-fixed-cut-off`          | 1.4.10        | violation                               | Fixed banners, panels and dialogs whose content runs past the edge              |
| `visual/reflow-fixed-too-tall`         | 1.4.10        | violation / needs-review (scrolls)      | Fixed dialogs and banners taller than 256 px with content out of reach          |
| `visual/reflow-vertical-text`          | 1.4.10        | violation / needs-review (block)        | Vertical writing that scrolls down at 256 px tall, or widens the page           |
| `visual/reflow-sticky-bars`            | 1.4.10        | needs-review                            | Fixed or sticky bars covering over half of a 320 × 256 screen                   |
| `visual/text-resize-clipped`           | 1.4.4         | violation (zoom) / likely (text-only)   | Text cut off at the 200% zoom layouts or with the text size doubled             |
| `visual/text-not-resizable`            | 1.4.4         | violation / needs-review                | Text that doesn't grow with zoom or text size (F94, `vw` text)                  |
| `visual/control-text-not-resized`      | 1.4.4         | likely                                  | Form control text fixed in px/pt while the page text grows (F80)                |
| `visual/text-spacing-clipped`          | 1.4.12        | violation / needs-review / likely       | Text cut off or overlapping with the WCAG text-spacing overrides                |
| `visual/text-spacing-inline-important` | 1.4.12        | likely                                  | Spacing below the minimums locked by an inline `!important`                     |
| `visual/text-spacing-control-lost`     | 1.4.12        | violation / likely (partly covered)     | Links, buttons and fields clipped or covered once the spacing is applied        |
| `visual/text-overlap`                  | 1.4.4, 1.4.10 | likely                                  | Text running into other text or controls after resize or reflow                 |
| `visual/resize-content-lost`           | 1.4.4         | needs-review                            | Links or controls gone at 200% zoom with nothing in their place                 |
| `visual/zoom-shortcut-blocked`         | 1.4.4         | needs-review                            | A script cancels Ctrl/Cmd + "+" or Ctrl + wheel for the whole page              |
| `visual/contrast-over-background`      | 1.4.3         | violation (median) / likely (worst 10%) | Real-pixel contrast of text over images, gradients, overlaps                    |
| `visual/placeholder-contrast`          | 1.4.3         | violation (median) / likely (worst 10%) | Real-pixel contrast of form field placeholders (any background)                 |
| `visual/generated-text-contrast`       | 1.4.3         | violation (median) / likely (worst 10%) | Real-pixel contrast of words added with `::before` / `::after`                  |
| `visual/hover-focus-text-contrast`     | 1.4.3         | violation (median) / likely (worst 10%) | Link and button text while hovered or keyboard-focused, worse than at rest      |
| `visual/non-text-contrast`             | 1.4.11        | likely                                  | Border, fill and icon contrast of fields, icon buttons, custom toggles          |
| `visual/state-change-contrast`         | 1.4.11        | likely                                  | Checked state or slider value of native custom controls under 3:1               |
| `visual/symbol-contrast`               | 1.4.11        | likely / needs-review                   | Real-pixel contrast of symbols (→, ✓, ×) and a close "X" named "Close", 3:1     |
| `visual/link-color-only`               | 1.4.1         | violation (under 3:1) / needs-review    | Links in text set apart from the text by color alone                            |
| `visual/target-size`                   | 2.5.8         | violation / needs-review                | Targets whose click area is under 24 × 24 CSS px and fails the 24px circle test |
| `visual/hover-content-not-dismissible` | 1.4.13        | violation / likely (nothing on screen)  | Covering hover/focus content that Escape doesn't close                          |
| `visual/hover-content-not-hoverable`   | 1.4.13        | violation (no gap) / likely             | Hover content that vanishes when the pointer moves onto it                      |
| `visual/hover-content-not-persistent`  | 1.4.13        | likely / needs-review (live message)    | Hover/focus content that hides itself (controlled clock, 10 s)                  |
| `visual/motion-without-pause`          | 2.2.2         | likely / needs-review                   | Content moving or updating for 5+ s with no working pause or frequency control  |
| `visual/animated-image-without-pause`  | 2.2.2         | likely / needs-review                   | Animated GIF/APNG/WebP looping or playing 5+ s with no pause control            |
| `visual/orientation-locked`            | 1.3.4         | violation (rotate message) / likely     | Content hidden or turned in portrait or landscape                               |

Each rule has a page in [`docs/rules/visual/`](../../../docs/rules/visual/) with the measurement method and its limits. Plain solid-color text contrast is left to axe-core in `@clear-a11y/engine-static`, so findings are never duplicated. Content that is only symbols is the exception: axe-core leaves it open ("only non-text characters"), and one letter used as an icon too (a close "X" named "Close", ACT afw4f7 Passed Example 7), so it is measured on any background against SC 1.4.11's 3:1, and a pass settles axe's question. Text axe-core doesn't check is measured on any background too: placeholders, words added with `::before`/`::after`, and gradient text (`background-clip: text`, measured from the gradient that fills each glyph pixel). Candidates are measured one per color pair first, then in kind order (text axe asks about, text no scanner measures, symbols), and identical placeholders, generated text and symbols on the same solid CSS background are measured once (`src/lib/contrast-plan.ts`). Past `maxContrastCandidates` the pass goes on to four times that number within a quarter of the time left (at most 20 s). Each contrast finding's fix names the nearest passing color of the same hue (`suggestTextColor`) and the CSS rule, file line and custom property that set the color (`colorSource`, CDP `CSS.getMatchedStylesForNode`). Text the pass can't measure (outlined text, a fill over a clipped background, a color it can't read) and candidates left over after the cap mark the page view incomplete (ADR 0026) instead of passing silently.

Hover and focus text contrast (1.4.3, #188) runs in the page's own state only. It takes the top document's links, buttons, `<summary>` elements and controls with a link, button, tab, menu item, option or switch role that have words and aren't disabled, and groups them by resting style (`planStateGroups`); controls with their own hover or focus listeners (read over CDP) form groups apart. With CSS transitions switched off, a cheap pre-pass forces `:hover`, then `:focus` and `:focus-visible`, on one control of each group with CDP `CSS.forcePseudoState` (`:hover` above it too, `:focus-within` above it for focus) and reads its text's look, with no pointer move, wait or screenshot. Groups whose look doesn't change in either state are covered. Wrappers that paint nothing (a transparent background with no image, filter or blend mode) are left out of the look, so links styled alike in lists of different depths share a group. For each state that changes the look, the pre-pass keeps a key (`stateMeasureKey`): when every changed text has a background CSS alone decides (as `sameAs`), no text shadow, full opacity and nothing else hit at five points of its box, the key is the text colors, thresholds and backgrounds, which give every glyph pixel the same ratio on any control; otherwise it is the group's own. Only changed groups and listener groups (`groupsToMeasure`) are measured for real, and only in the states that change (`statesToMeasure`): a state whose key already passed (`statePassed`: every changed text captured whole, with at least 20 glyph pixels, at or above its threshold) is skipped, a group with nothing left is covered, and a key that fails stands for nothing, so each control that shares it is measured and keeps its own finding. Groups are measured most-shared first (`orderGroupsToMeasure`: the groups with a state key the most groups share, then those with fewer states to show, then page order; groups without keys, such as listener groups, last), so the time goes furthest. Measuring goes up to `maxHoverFocusContrast` (40) groups within a fifth of the time left, at least 5 s when there is time (that floor never takes more than 40% of the time left) and at most 15 s (`stateBudgetUntil`): it reads each text element's look at rest, with the pointer on the control (at the middle of its box, else the middle of its first line box from `getClientRects`, so a link that wraps across lines gets a point, else other points across its box: `hoverPointCandidates`, shared with the hover content checks), and with keyboard focus (Escape, then focus by script; the state counts only when the control matches `:focus-visible`). Only text whose look a state changes (color, opacity, shadow, size, weight, or a background, filter or blend mode behind it) is captured, with the same two-shot glyph measurement as the other text rules, without scrolling so the pointer stays on it, and only while the control is still in the state. Text that fails in a state is measured at rest too, and the state is reported only when it is worse than rest (`detectHoverFocusTextContrast`): failing resting text is the default-state rules' finding. Findings carry a crop taken while the state was shown. Changed groups left unmeasured, or groups the pre-pass didn't reach, mark the page view incomplete for the rule (ADR 0026); groups that look as at rest, or whose changed states a passing key covered, don't. A measurement that throws on a page that is still there leaves its group unmeasured (a gap) and the walk goes on (`walkStateGroups`); one that throws because the page went away (a focus handler that loads another page: `isNavigationError`, or a new address or a page without the probe) keeps its group counted and ends the check, so such a page isn't reported as a gap for this rule. The pointer, focus, transitions and scroll positions are put back afterwards.

Text contrast reads the text color in any CSS Color 4 form the browser reports (`oklch()`, `lab()`, `color(display-p3 ...)` and the rest; `parseCssColor`), and it measures text inside open shadow roots and same-origin frames. The page walk behind that is `src/lib/composed.ts`, installed in the page as `window.__ca11yComposed` next to the probe. The text resize checks use it too: clipping boxes (shared with text spacing and reflow) and text sizes are measured in open shadow roots and same-origin frames. The reflow checks walk it too, except frames, which scroll their own content: a wide element inside a web component is named, not its host. Text spacing applies its overrides there as well (an adopted style sheet in each open shadow root, a `<style>` in each same-origin frame), and the text line boxes behind every overlap check (spacing, resize and reflow) are measured in shadow roots and frames, placed in the top page. Non-text contrast (1.4.11) walks open shadow roots too, so design-system fields are measured; it also measures the checkboxes, radio buttons, switches and sliders a page draws itself, skips controls the browser draws (a style-free copy in a shadow root gives the browser's own border and fill), and compares a native control's two states (checked or not, or a slider's two ends) on screenshots taken without firing events. The other checks still walk the top document only and can switch to it.

Text spacing (1.4.12) first reports spacing that a style attribute locks below the WCAG minimums with `!important` (W3C ACT 24afc2, 9e45ec, 78fd32). It then applies the W3C bookmarklet's style, and sets the same values as inline `!important` styles on elements whose style attribute would beat that style sheet, so the layout shows what a person's own style sheet would do; each changed style attribute is put back exactly afterwards. Clipping uses the decision shared with text resize and reflow (`classifyNewClips`): text cut off mid-line is a `violation`, a clean truncation (an ellipsis, or a one-line box that still shows its whole line) is `needs-review`, and boxes that only start clipping with the spacing count too. A clipping finding names the declarations that fix the box's size, read from the cascade through CDP `CSS.getMatchedStylesForNode`, with a fix from WCAG techniques C35 and C36; with screenshots on, clipping and overlap findings carry a crop without the spacing (`evidence.data.beforeScreenshot`) next to the crop with it. Last, it looks for lost function (`visual/text-spacing-control-lost`, #212): before the spacing it hit-tests the top document's links, buttons and fields (up to 150) with `document.elementFromPoint` at up to 12 points each, scrolling only the window to them, and tests them again with the spacing on. A control no point lands on any more, because it was pushed outside a box that hides its overflow or covered by content that grew, is a `violation`; one still hit in places but covered at two or more points is `likely`. Points off screen, in a box people can scroll, or under a fixed bar or a pop-up are not judged. For each loss it turns the spacing off and tests the control again (the control measurement): a control that isn't clickable without the spacing either is dropped, and a `violation` caused by a box that already hid content without the spacing, or that ends its content in an ellipsis, is lowered to `likely`. Text drawn over a lost control isn't also reported as overlap.

Reflow (1.4.10) lays the page out at 320 × 256 CSS px. Besides sideways scrolling and overlap, it compares clipping boxes with the page's own layout (a box already cut off at a 200% zoom layout is reported once, by `visual/text-resize-clipped`, which then cites 1.4.10 too), measures fixed elements against the screen's edges (left and right, and top and bottom for elements taller than the screen; a fixed element already cut off at the page's own size is asked about, not failed), measures fixed and sticky bars halfway down the page (page's own state only), and, from viewports at least 1024 px wide, compares the links, buttons and fields shown with the wide layout. Menu buttons and other toggles that only appear at 320 px are opened to look for what is missing, and closed again; so is a carousel's "next" button, to tell a working carousel from a sideways-scrolling row. Pages written in vertical lines (`writing-mode: vertical-*` on the body) reflow to the 256 px height instead: they scroll sideways by design, so the engine looks for content taller than the screen, and measures pinned bars across the width halfway along the page (#197). Sideways-scrolling findings name the CSS behind each culprit and its parent (`width`, `min-width`, `white-space`, `display`, `flex-wrap`, `grid-template-columns`, read through CDP `CSS.getMatchedStylesForNode`) and write the fix for the cause (WCAG techniques C31, C32, C37, C38); clipping findings name the declarations that fix the box's size, read at 320 px; overlap findings carry a crop taken at 320 px. The viewport and scroll positions are restored afterwards.

Content on hover or focus (1.4.13) finds triggers from stylesheet rules, ARIA, tooltip attributes and navigation fly-outs (the shared `findHoverTriggers` in `@clear-a11y/browser`), plus hidden `role="tooltip"`, hint popovers, `aria-haspopup` in navigation and elements with their own hover or focus listeners (read over CDP, so tooltips built only with script are found). It groups them by component and tests one of each component first, up to `maxHoverTriggers`. Each trigger is tested in hover mode and in focus mode. A wrapper that shows the same content as a trigger inside it is tested once. A page's other states (a menu or a dialog opened) test only components its default state did not. After each step the check waits two animation frames and for running transitions to end, instead of a fixed time. While it is tested, the page's timers run on a controlled clock installed in that page only (`installHoverClock`): persistence moves the clock `hoverPersistMs` (10 s) forward instead of waiting. Navigations are held back and `window.open` does nothing meanwhile. "Hoverable" moves the pointer along a path that stays inside the trigger and the content when they touch, so content that vanishes then is a proven failure (F95, `violation`); across a gap it stays `likely`. "Dismissible" confirms the covered content on a capture taken with the content hidden. Findings carry a crop of the trigger with its content shown.

Text resize (1.4.4) lays the page out at half the viewport and, from viewports wider than 1024 px, at 512 × 320 (200% zoom of a 1024 × 640 window). It counts boxes that only start clipping in those layouts (a fixed height from a media query), and, in the first layout and the page's own state, compares the links, buttons and fields shown with the full-size layout (`visual/resize-content-lost`). Text-only resize doubles the browser's default text size (Chromium's font size setting, through CDP `Page.setFontSizes`); when the page's text doesn't follow that setting (all `px`), it forces every font size to double instead, with any `px` line height (`scaledLineHeight`), as zoom and Firefox's text-only zoom do. Overlap counts only past the band above the letters that a tight line height's line boxes share (`textBoxesOverlap`). Font sizes are compared across the layouts and with the setting (F94, F80). Before asking about text shortened at a clean edge, it looks for the full text on the page (a `title`, the link or disclosure control right after the box, a control that expands it, or the same text elsewhere) and records a pass when it finds one. Clipping findings name the CSS that fixes the box's size (CDP `CSS.getMatchedStylesForNode`), and clipping and overlap findings carry crops from before and after the change. The viewport and the setting are restored afterwards. Last of all, in the page's own state, it sends the zoom-in shortcuts to the page as synthetic events and reports the ones a script cancels (`visual/zoom-shortcut-blocked`).

Cost per page view: the text-size pass replaces the forced-font pass (one layout either way; pages whose text is all in `px` get both); the lost-content comparison adds two page evaluations to the first zoom layout and no layout; the shortcut check is one evaluation; the lost-function check of text spacing is two page evaluations with no extra layout, plus a spacing-off layout and a third evaluation on pages where a control loses points. CSS lookups, the full-text search and the before crops only run on pages with findings, and are capped (10 lookups per layout, 5 searches, 5 crops).

## Configuration

Options live under `visual` in the Clear A11Y config. All are optional.

```json
{
  "visual": {
    "reflow": true,
    "textResize": true,
    "textSpacing": true,
    "contrast": true,
    "nonTextContrast": true,
    "linkColor": true,
    "targetSize": true,
    "hover": true,
    "motion": true,
    "orientation": true,
    "animatedImages": true,
    "motionObserveMs": 2100,
    "motionCarouselObserveMs": 5500,
    "maxContrastCandidates": 40,
    "maxNonTextCandidates": 40,
    "maxHoverTriggers": 6,
    "maxHoverFocusContrast": 40,
    "hoverPersistMs": 10000,
    "targetSizeEquivalent": ["#pager-compact a"],
    "targetSizeNarrow": false
  }
}
```

`targetSizeEquivalent` lists small targets that have a large-enough equivalent elsewhere on the page; their target-size findings become `needs-review` (a link to the same address as a large target is found on its own). `targetSizeNarrow` measures targets again at a phone width (375 × 812); it is off by default until its cost is benchmarked. Target size is measured by the area that takes the click (`::before`/`::after` hit areas, labels of checkboxes and radios), plain links and buttons at the browser's default size are `needs-review`, and the rule settles axe's `target-size` on the same target (ADR 0034). Slow checks (contrast, hover and focus text contrast, non-text contrast, hover) stop early when the engine's time budget (80% of `timeoutMs`, at least 5 seconds) is nearly used up. The engine then reports the page view as cut short, and the scan result lists it in `incompletePages`, so findings missing there don't count as fixed (ADR 0026).

The pure measurement helpers are exported for reuse and testing: `contrastRatio`, `relativeLuminance`, `isLargeText`, `failsSpacing`, `overlappingPairs`, `newlyClipped`, `effectiveGrowth`, `zoomLayouts`, `glyphContrast`, `decodePng`, `readImageAnimation`, `pointerPath`, `gapBetween`, `pickTriggers`, `coverConfirmed`, `installHoverClock` and more.

## Development

```sh
pnpm nx test @clear-a11y/engine-visual              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-visual  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=visual --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/visual
