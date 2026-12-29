---
id: visual/hover-content-not-persistent
title: Hover or focus content disappears on its own
engine: engine-visual
wcag: [1.4.13]
tier: likely
---

# Hover or focus content disappears on its own

**Rule:** `visual/hover-content-not-persistent` · **WCAG:** 1.4.13 · **Tier:** `likely` (`needs-review` for live messages) · **Engine:** `engine-visual`

## What it catches

A tooltip or popup that appears on hover or focus hides itself after a short time (usually a timer), although the pointer and focus haven't moved and nobody dismissed it.

## Who it affects

People who read slowly, use magnification or need time to understand the content. It's gone before they finish.

## How it's measured

Uses the triggers and the open step from [`visual/hover-content-not-dismissible`](hover-content-not-dismissible.md), in hover mode and in focus mode. Trigger discovery includes open shadow roots (web components); closed shadow roots can't be read and aren't searched (details on that page).

The page's timers run on a controlled clock while a trigger is tested: `setTimeout` and `setInterval` callbacks don't run on their own, and the engine moves time forward when it wants them to. Right after the content appears, it moves the clock 10 seconds forward (`visual.hoverPersistMs`), running every timer that falls due in that time in order, and moving `Date.now()` and `performance.now()` with it. It doesn't wait those 10 seconds, so a tooltip that hides itself after 3 or 5 seconds is caught in milliseconds. If the content is gone while the pointer is still on the trigger (or focus is still on it), the finding is `likely`. If the pointer or focus moved meanwhile, nothing is reported.

Content inside a live region (`role="status"`, `"alert"` or `"log"`, or `aria-live`) may hide because it is no longer valid, which 1.4.13 allows (a "Copied" confirmation). Then the finding is `needs-review` and asks that question. Content that stays but changes its text (a "last synced 5 seconds ago" status) is not reported.

The clock belongs to the page under test only: it is not Playwright's `page.clock`, which would also fake the time on the other tabs of the browser context. Timers a script saved a reference to before the test, CSS animations and transitions, and `requestAnimationFrame` loops keep real time, so content hidden by them can be missed.

It's `likely` rather than `violation` because the engine can't always tell whether the information became invalid.

With screenshots on, the finding has a crop of the trigger with its content shown, taken before the clock moved on.

## How to fix

Remove auto-hide timers. Keep the content until the pointer or focus leaves, the user presses Escape, or the information is no longer valid.

```js
// Before
show();
setTimeout(hide, 600);
// After
wrap.addEventListener('mouseleave', hide);
wrap.addEventListener('focusout', hide);
document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
```

## WCAG

[SC 1.4.13 Content on Hover or Focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) (AA), "persistent".

## Examples

- Barrier: [`fixtures/site/visual/hover-content-not-persistent.html`](../../../fixtures/site/visual/hover-content-not-persistent.html) (hint hides after 600ms)
- Correct pattern: [`fixtures/site/visual/hover-content-not-persistent-ok.html`](../../../fixtures/site/visual/hover-content-not-persistent-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-timer.html`](../../../fixtures/site/visual/hover-content-timer.html) (tooltip hides after 3 seconds, which a one-second wait missed)
- Correct pattern: [`fixtures/site/visual/hover-content-timer-ok.html`](../../../fixtures/site/visual/hover-content-timer-ok.html) (a status that updates its text every second and stays)
