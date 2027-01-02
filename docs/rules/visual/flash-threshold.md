---
id: visual/flash-threshold
title: Content flashes more than three times a second
engine: engine-visual
wcag: [2.3.1]
tier: violation
---

# Content flashes more than three times a second

**Rule:** `visual/flash-threshold` · **WCAG:** 2.3.1 · **Tier:** `violation` / `needs-review` · **Engine:** `engine-visual`

**Opt-in.** This check records each page for a few seconds, so it is off by default. Turn it on with `"visual": { "flash": true }` in the config.

## What it catches

Part of the page flashes more than three times in one second over an area large enough to be dangerous. Typical examples: a "flash sale" banner that blinks between two colours, a video or animated GIF with rapid bright cuts, a canvas game or ad that strobes, or a notification that blinks quickly over a big area.

A flash is a pair of opposite changes in brightness (brighter then darker, or darker then brighter). It counts when either:

- the relative luminance changes by at least 10% of the full range, and the darker state is below 80% (a **general flash**), or
- the change is to or from a saturated red (a **red flash**).

The area limit is a quarter of a 10 degree field of view. The W3C guidance turns that into a 341 x 256 px rectangle on a 1024 x 768 screen, so a quarter is 21,824 CSS px², about 148 x 148 px. Smaller flashing parts don't fail, however fast they flash.

## Who it affects

People with photosensitive epilepsy, for whom flashing above these thresholds can cause seizures, in some cases on first exposure. Flashing can also cause migraines, nausea or disorientation in people with other conditions. This is one of the few criteria where failing can cause physical harm, so it has no exceptions.

## How it's measured

The method is that of EA's [IRIS](https://github.com/electronicarts/IRIS) (BSD-3-Clause), ported to TypeScript and adapted for web pages. It runs once per page (default state), in parallel with the other visual checks.

1. **Record.** The page is loaded again on its own tab, with a clock installed before the page's scripts run (`setTimeout`, `setInterval`, `requestAnimationFrame`, `Date` and `performance.now()`) and `prefers-reduced-motion: no-preference`. Page time is stopped, and CSS animations, transitions, Web Animations, playing videos and SVG animations are paused. Then page time moves forward 1/30 of a second at a time for 3 seconds (`visual.flashObserveMs`), with a screenshot of the viewport after each step. Animations, videos and SVG animations replay from their own start, the way they played when the page loaded. So the recording is a steady 30 frames a second of page time, however slow the computer is. A page where nothing can move is not recorded.
2. **Animated GIFs** play on the browser's own clock, so they are hidden during the recording. Their files are downloaded (up to 20 per page) and decoded instead, then played on their own timeline at their shown size.
3. **Content the clock can't stop.** Four screenshots over about 3/4 of a second while page time is stopped, and four more after the recording, find what still changes: APNG and WebP images, CSS background images, and canvases drawn by workers. A flash there can't be timed, so it is only ever a question.
4. **Analyse.** Each frame is reduced to cells of 8 x 8 CSS px. Rectangles of a quarter of the field (six shapes from 152 x 152 to 336 x 72 px, at every position) are treated the way IRIS treats a video frame: their mean luminance and mean red value in each frame, changes in one direction added up until they reach the threshold (one transition), and more than six transitions (more than three flashes) in any one second fail. Changes older than a second drop out, so a slow fade is not a flash.
5. **Moving content.** Averaging over a quarter of the field keeps scrolling text and sliding pictures from counting: some cells get brighter while others get darker. The check also measures how much the field around a failing rectangle changes the same way at once (its coherence). A large high-contrast pattern sliding fast can still fail a rectangle, but with a low coherence it is a question, not a violation.

| Situation                                                                             | Tier           |
| ------------------------------------------------------------------------------------- | -------------- |
| Three flashes a second or fewer, or a change of less than 10%                         | no finding     |
| More than three flashes a second over less than about 80% of the area limit           | no finding     |
| More than three flashes a second over the area limit, measured with page time stopped | `violation`    |
| The same over about 80% to 100% of the limit (the real area may be a little larger)   | `needs-review` |
| The flashing area also changed while page time was stopped (its speed is not known)   | `needs-review` |
| Its parts change in opposite directions at once, like a moving pattern                | `needs-review` |

The evidence records the kind (general or red), the transitions in the worst second, the area measured, the limit, where on the page it flashes, when, and the coherence.

**Fixed or just not checked?** The check is an opt-in family of its own (`flash`). A later scan with `visual.flash` off can't see flashing, so a flash finding missing from that scan is not counted as fixed. The same holds when the check fails or runs out of time on a page. Scan again with `visual.flash` on, or retest, to confirm a fix.

**Not covered:** the part of the page below the first screen (only the viewport is recorded), flashing that starts only after a click or hover, a CSS animation that finished before the page settled and keeps no end state (`animation-fill-mode`), timers in workers, and the first seconds of script-driven flashing (timers run on from the moment the recording starts). Flashing in iframes is stepped with the page (up to 10 frames). IRIS's pattern detection and its "extended failure" are broadcast rules, not part of WCAG 2.3.1, and are not checked.

## How to fix

Don't flash. If something must draw attention, change it slowly (a fade over a second or more), or change it once:

```css
/* Barrier: 4 flashes a second over a large area. */
.sale-banner {
  animation: blink 250ms steps(1) infinite;
}

/* Better: a slow pulse, under one flash a second, that stops. */
.sale-banner {
  animation: pulse 2s ease-in-out 3;
}
@keyframes pulse {
  50% {
    background: #fff3cd;
  }
}
```

If the flashing can't go, make it small (under 21,824 CSS px², about 148 x 148 px, in any 341 x 256 px area), reduce the contrast of the change to under 10% of the luminance range, and avoid saturated red. For videos and GIFs, edit the source, or check it with a photosensitive epilepsy analysis tool before publishing. Also stop the animation for people who ask for reduced motion (`@media (prefers-reduced-motion: reduce)`), though that doesn't fix the flash for everyone else.

## WCAG

[SC 2.3.1 Three Flashes or Below Threshold](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) (A): web pages do not contain anything that flashes more than three times in any one second period, or the flash is below the general flash and red flash thresholds. See also the definition of [general flash and red flash thresholds](https://www.w3.org/TR/WCAG22/#dfn-general-flash-and-red-flash-thresholds) and technique [G19](https://www.w3.org/WAI/WCAG22/Techniques/general/G19) (ensuring that no component of the content flashes more than three times in any 1-second period).

## Examples

- Barrier: [`fixtures/site/visual/flash-threshold.html`](../../../fixtures/site/visual/flash-threshold.html) (a 176 x 176 px grey square flashing four times a second for three seconds; `violation`). **It flashes when opened**: it is kept small, grey and short, and it doesn't flash when your system asks for reduced motion.
- Correct pattern: [`fixtures/site/visual/flash-threshold-ok.html`](../../../fixtures/site/visual/flash-threshold-ok.html) (a pulse once a second, and a wide panel that changes by less than 10%)

The benchmark scores this rule in its own section ("Flash layer"), from `fixtures/expected-flash/`, with `visual.flash` on.
