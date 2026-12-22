---
id: visual/motion-without-pause
title: Moving content without a pause control
engine: engine-visual
wcag: [2.2.2]
tier: likely
---

# Moving content without a pause control

**Rule:** `visual/motion-without-pause` · **WCAG:** 2.2.2 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-visual`

## What it catches

Content that starts moving, scrolling, blinking or updating by itself, keeps going for more than five seconds, is shown next to other content, and has no control to pause, stop or hide it. Typical examples: a scrolling news ticker, a carousel that rotates on a timer, a CSS animation that loops forever, text that refreshes every second.

## Who it affects

People with attention deficit disorders or other cognitive disabilities, who can't focus on the rest of the page while something moves. People who read slowly, or use screen magnification, who can't finish reading text that moves away. Screen reader users, when auto-updating content keeps changing under them.

## How it's measured

The check runs once per page (default state), on a second page of the same browser context so it can watch for a few seconds while the other visual checks run in parallel.

1. **Watch with `prefers-reduced-motion: no-preference`**, which is what most people get. The page is loaded and watched for `visual.motionObserveMs` (2100 ms by default), or `visual.motionCarouselObserveMs` (5500 ms) when a carousel, slider, slideshow, ticker or marquee is on the page without a running animation to explain it.
   - CSS animations and Web Animations come from `document.getAnimations()`: running ones that last forever or longer than five seconds.
   - Script-driven motion (timers, `requestAnimationFrame`) is seen with a `MutationObserver` on `style`, `class`, `hidden`, `src`, text and children. It counts when changes repeat (two separate bursts, or continuous changes for most of the window). Inside a carousel a single change counts, because carousels rotate.
   - Not counted: loading indicators (`role="progressbar"`, `aria-busy`, spinners and loaders by name), dots smaller than 16 × 16 px, and content that is the only thing on the page.
2. **Look for a control** next to the moving content (in its closest containers): a button, switch or checkbox named like "Pause", "Stop", "Hide", "Close" or "Turn off autoplay". `<input type="button">`, `type="submit"` and `type="reset"` count, named by their `value` (a submit button inside a form is never clicked). If none is that close, a control anywhere on the page counts when its name says what it stops: "Pause all animations", "Stop the carousel", "Pause changes", "Stop updates", "Hide changing content", or a bare "Pause" or "Stop". Of those, the one that shares the closest container with the moving content is used. A "Close" or "Hide details" button elsewhere on the page says nothing about the motion and is not used. The engine activates the control and watches again. If the motion stopped or the content is gone, nothing is reported.
3. **Look for controls that take one more step**, for content still moving. SC 2.2.2 also accepts a way to control how often auto-updating content updates, and a pause button doesn't have to be in view from the start. The engine reloads the page for each try, and tries at most three things:
   - **A frequency setting**: a text, number, range or select field named like "Update every", "Refresh interval", "Content change frequency (seconds)", "Speed" or "Delay". The engine sets it to its slowest value: an option such as "Never" or "Off", else the option with the longest time ("5 minutes"); for a typed value, a long interval (the field's `max`, or 60 seconds) or a low speed (its `min`, or 0). Then it presses the button next to it that applies the setting ("Change frequency", "Apply"), if there is one.
   - **A pause control behind an opener**: a button on the same page named like "Settings", "Options", "Controls", "Playback" or "Control changes" (a disclosure or a dialog opener). The engine presses it, then presses the pause, stop or hide control it revealed ("Pause changes", "Hide changes", an "Autoplay" switch), or sets a frequency field it revealed.

   The names only choose what to try. The engine then watches again, and only a measured result counts: the motion stopped, the content is gone, or it updates at most half as often as before. The engine never presses a submit button inside a form, a link to another page, or a control whose name reads like it deletes, clears, resets, sends, pays or signs out, and it stops trying if the page navigates away.

4. **Watch again with `prefers-reduced-motion: reduce`** (after a reload) for the content that still has no working control, to learn whether it honours the user's system setting.

| Situation                                                                                         | Tier           |
| ------------------------------------------------------------------------------------------------- | -------------- |
| A control stops or hides it                                                                       | no finding     |
| A frequency setting, or a control behind an opener, stops it or slows it to half the rate or less | no finding     |
| A control was found but motion continued after activating it                                      | `needs-review` |
| No control, motion stops only with reduced motion                                                 | `needs-review` |
| No control, motion continues even with reduced motion                                             | `likely`       |

Honouring `prefers-reduced-motion` helps the people affected, but WCAG doesn't list it as a sufficient way to meet SC 2.2.2: the SC asks for a mechanism on the page, and most people never change the system setting. Because that interpretation is debated, it lowers the finding to `needs-review` instead of hiding it. The scanner's other checks keep running with reduced motion (the scanner's default), so they measure a still page.

When the engine tried a frequency setting or an opener and the motion kept going, the message names what it tried and the evidence lists it (`triedControls`). These tries never change the tier: without a measured stop or slow-down, the finding stays as the table above says.

Not covered: videos, motion that starts later than the watch window, and carousels that rotate more slowly than the longer window. Animated GIF, APNG and WebP images are covered by [`visual/animated-image-without-pause`](animated-image-without-pause.md).

## How to fix

Give every moving part a visible control right next to it that really stops it, and keep honouring reduced motion as well.

```html
<section class="ticker" aria-label="Latest headlines">
  <div class="ticker-window"><div class="ticker-track">...</div></div>
  <button type="button" aria-pressed="false" id="pause">Pause headlines</button>
</section>
<script>
  pause.addEventListener('click', () => {
    const paused = ticker.classList.toggle('paused'); // .paused .ticker-track { animation-play-state: paused }
    pause.setAttribute('aria-pressed', String(paused));
  });
</script>
<style>
  @media (prefers-reduced-motion: reduce) {
    .ticker-track {
      animation: none;
      flex-wrap: wrap;
    }
  }
</style>
```

For carousels: don't autoplay, or stop on hover and focus and provide a Pause button. For auto-updating content: let users pause updates or choose how often they happen.

## WCAG

[SC 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (A): for moving, blinking or scrolling information that starts automatically, lasts more than five seconds and is presented in parallel with other content, there is a mechanism to pause, stop or hide it, unless the movement is essential. Related techniques: [G4](https://www.w3.org/WAI/WCAG22/Techniques/general/G4) (allowing the content to be paused and restarted), [G11](https://www.w3.org/WAI/WCAG22/Techniques/general/G11) (content that blinks for less than five seconds); failures [F16](https://www.w3.org/WAI/WCAG22/Techniques/failures/F16) (scrolling content without a way to pause it) and [F7](https://www.w3.org/WAI/WCAG22/Techniques/failures/F7) (blinking content without a way to stop it).

## Examples

- Barrier: [`fixtures/site/visual/motion-without-pause.html`](../../../fixtures/site/visual/motion-without-pause.html) (an endless CSS ticker; `likely`)
- Barrier: [`fixtures/site/visual/motion-without-pause-carousel.html`](../../../fixtures/site/visual/motion-without-pause-carousel.html) (a carousel that rotates every two seconds and only stops with reduced motion; `needs-review`)
- Correct pattern: [`fixtures/site/visual/motion-without-pause-ok.html`](../../../fixtures/site/visual/motion-without-pause-ok.html) (both have working pause buttons)
- Correct pattern: [`fixtures/site/visual/motion-without-pause-page-control-ok.html`](../../../fixtures/site/visual/motion-without-pause-page-control-ok.html) (a bid that updates on its own, paused by an `<input type="button" value="Pause updates">` in the page header, as in the passed examples of W3C ACT rule efbfc7)
- Correct pattern: [`fixtures/site/visual/motion-without-pause-frequency-ok.html`](../../../fixtures/site/visual/motion-without-pause-frequency-ok.html) (an exchange rate that updates every second, with an "Update every" select that sets how often, as in passed example 4 of W3C ACT rule efbfc7)
- Correct pattern: [`fixtures/site/visual/motion-without-pause-settings-ok.html`](../../../fixtures/site/visual/motion-without-pause-settings-ok.html) (a match clock that updates on its own, with "Pause live updates" inside a "Live update settings" disclosure, as in passed example 5 of W3C ACT rule efbfc7)
