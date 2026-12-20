---
id: visual/animated-image-without-pause
title: Animated image without a pause control
engine: engine-visual
wcag: [2.2.2]
tier: likely
---

# Animated image without a pause control

**Rule:** `visual/animated-image-without-pause` · **WCAG:** 2.2.2 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-visual`

## What it catches

An animated GIF, APNG or WebP image that loops forever, or plays for more than five seconds, next to other content, with no control to pause, stop or hide it. Typical examples: an animated sale banner, a looping "how it works" GIF next to instructions, a dancing mascot in the header.

## Who it affects

People with attention deficit disorders or other cognitive disabilities, who can't focus on the rest of the page while something keeps moving. People with vestibular disorders, for whom constant motion can cause dizziness or nausea.

## How it's measured

An animated image plays inside the browser's image decoder. CSS and Web Animations APIs and DOM mutations don't show it, so [`visual/motion-without-pause`](motion-without-pause.md) can't see it. This rule reads the image file instead. It runs once per page (default state), after the other visual checks.

1. **List the images.** Visible `<img>` and `<input type="image">` elements, at least 16 px on one side, up to 40 per page. Not counted: loading indicators (inside `role="progressbar"` or `aria-busy="true"`, or named like a spinner or loader), and images that are the only content on the page (SC 2.2.2 is about content shown next to other content).
2. **Read the files.** Each image file the browser shows (up to 20 per page, each read up to 8 MB) is downloaded through the browser context, so signed-in images load too, and `data:` URLs are read directly. The frame headers are read from the bytes. The image data itself is never decoded:
   - **GIF:** one frame per image descriptor, its delay from the graphic control extension, and the loop count from the `NETSCAPE2.0` block.
   - **APNG:** the frame count and play count from `acTL`, each frame's delay from `fcTL`.
   - **WebP:** the animation flag in `VP8X`, the loop count in `ANIM`, each frame's duration in `ANMF`.
   - **AVIF:** an image sequence (`avis` brand) counts as animated, but its timing isn't read.

   Timing follows what Chromium shows. Delays of 10 ms or less play as 100 ms. A GIF without a loop block plays once, and a GIF loop count of N plays N + 1 times. APNG and WebP counts are total plays, and 0 means forever.

3. **Decide how long it plays.** One frame means it's a still image. More than one frame that loops forever, or plays for more than five seconds in total, counts as long. An animation that stops by itself within five seconds passes ([G152](https://www.w3.org/WAI/WCAG22/Techniques/general/G152)).
4. **Look for a control.** The same search as the motion check: a button, switch or checkbox named like "Pause", "Stop" or "Hide" in the image's closest containers, or a page-wide "Pause all animations". The engine activates it. If the image is then gone, or shows a file that doesn't animate (or stops within five seconds), that's a pass.
5. **Check reduced motion.** For an image inside a `<picture>` with a `prefers-reduced-motion` source, the engine reads which file shows with and without reduced motion, then puts the page's setting back.

| Situation                                                            | Tier           |
| -------------------------------------------------------------------- | -------------- |
| Still, or stops by itself within five seconds                        | no finding     |
| A control stops or hides it                                          | no finding     |
| Loops forever or plays more than 5 s, no control                     | `likely`       |
| Loops forever or plays more than 5 s, still only with reduced motion | `needs-review` |
| A control was found, but the image still animates after it           | `needs-review` |
| Animated, but how long it plays can't be read (AVIF, a cut-off file) | `needs-review` |

Not covered: CSS background images, SVG animations, `<canvas>`, video (`<video>` autoplay is covered by `at/media-*` and `at/audio-autoplay-no-control`), and `blob:` URLs.

## How to fix

The simplest fix is an image that stops by itself: export the GIF with a loop count, so it plays for five seconds or less. Otherwise, show a still image with a Play button, or put a Pause button right next to the animation that swaps in a still image:

```html
<figure>
  <img id="demo" src="demo.gif" alt="Dragging a file onto the upload area" />
  <figcaption>
    <button type="button" id="pause-demo" aria-pressed="false">Pause animation</button>
  </figcaption>
</figure>
<script>
  const img = document.getElementById('demo');
  const button = document.getElementById('pause-demo');
  button.addEventListener('click', () => {
    const paused = button.getAttribute('aria-pressed') !== 'true';
    img.src = paused ? 'demo-still.png' : 'demo.gif';
    button.setAttribute('aria-pressed', String(paused));
  });
</script>
```

Also honouring reduced motion is good practice, but it doesn't replace the button:

```html
<picture>
  <source srcset="demo-still.png" media="(prefers-reduced-motion: reduce)" />
  <img src="demo.gif" alt="Dragging a file onto the upload area" />
</picture>
```

## WCAG

[SC 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (A): moving content that starts automatically, lasts more than five seconds and is shown next to other content needs a way to pause, stop or hide it. Related techniques: [G152](https://www.w3.org/WAI/WCAG22/Techniques/general/G152) (setting animated GIFs to stop blinking after n cycles, within 5 seconds) and [G4](https://www.w3.org/WAI/WCAG22/Techniques/general/G4) (allowing the content to be paused and restarted).

## Examples

- Barrier: [`fixtures/site/visual/animated-image-without-pause.html`](../../../fixtures/site/visual/animated-image-without-pause.html) (a GIF that loops forever; `likely`)
- Barrier: [`fixtures/site/visual/animated-image-without-pause-picture.html`](../../../fixtures/site/visual/animated-image-without-pause-picture.html) (still only with reduced motion; `needs-review`)
- Correct pattern: [`fixtures/site/visual/animated-image-without-pause-ok.html`](../../../fixtures/site/visual/animated-image-without-pause-ok.html) (a GIF that plays once for two seconds, and a looping GIF with a working Pause button)

The fixture GIFs are built by `node fixtures/scripts/build-gifs.mjs`.
