---
id: at/motion-actuation
title: Feature operated by device motion
engine: engine-at
wcag: [2.5.4]
tier: needs-review
---

# Feature operated by device motion

**Rule:** `at/motion-actuation` · **WCAG:** 2.5.4 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

The page registers a `devicemotion`, `deviceorientation` or `deviceorientationabsolute` listener on `window` (or `document`) during load, and moving the device changes the page. Pages that only start listening after the user turns a motion feature on are not reported.

The engine has no real device, so it fires simulated motion events (tilting left and right, a shake) and records which elements change, leaving out what the page changes by itself:

- **Nothing changes:** not reported. A listener that only counts readings (statistics, analytics) operates nothing. The engine tries again after a second, because shake detectors often ignore a shake right after the page loads.
- **Something changes:** the engine looks for the two things 2.5.4 asks for, by trying them from a fresh load each time:
  - **A control that does the same thing.** A button whose click changes the same element the motion changed (for example the value next to a slider), or an enabled slider, number field or select that motion moves. Buttons whose names say they delete, buy or send something are never clicked.
  - **A way to turn the motion response off.** A checkbox, switch or button named for motion ("Disable motion", "Turn off tilt control", "Shake to undo") after which simulated motion changes nothing.

When both are found, nothing is reported. Otherwise the question names what was found and asks about the rest.

## Who it affects

- People whose phone or tablet is mounted on a wheelchair, who can't shake or tilt it.
- People with tremors or spasms, who trigger motion features by accident.

## Tier

`needs-review`. With nothing found, the question is "Can everything that responds to moving the device also be done with a normal control, and can the motion response be turned off?". With one half found, it names that control and asks about the other. A control that changes the same element may still cover only part of what motion does (only "Increase" for a tilt that goes both ways), and the motion may be essential (a pedometer), so a human decides. See [Understanding 2.5.4 Motion Actuation](https://www.w3.org/WAI/WCAG22/Understanding/motion-actuation.html).

## How to fix

Offer a button for the same function and keep motion off until the user opts in:

```html
<button type="button" id="undo">Undo</button>
<label><input type="checkbox" id="shake" /> Shake to undo</label>
```

## Examples

- Barrier: [`fixtures/site/wcag/2-5-4-motion-actuation.html`](../../../fixtures/site/wcag/2-5-4-motion-actuation.html)
- Correct pattern: [`fixtures/site/wcag/2-5-4-motion-actuation-ok.html`](../../../fixtures/site/wcag/2-5-4-motion-actuation-ok.html) (motion off until the user turns it on), [`fixtures/site/wcag/2-5-4-motion-controls-ok.html`](../../../fixtures/site/wcag/2-5-4-motion-controls-ok.html) (buttons do the same, and a checkbox turns tilting off) and [`fixtures/site/wcag/2-5-4-motion-no-change-ok.html`](../../../fixtures/site/wcag/2-5-4-motion-no-change-ok.html) (a listener that changes nothing)
