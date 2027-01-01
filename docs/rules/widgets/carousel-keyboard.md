---
id: widgets/carousel-keyboard
title: Carousels change slides with the keyboard and report the shown slide
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Carousels change slides with the keyboard and report the shown slide

**Rule:** `widgets/carousel-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` · **Engine:** `engine-widgets`

## What it catches

Two carousel failures:

- **No key changes the slide.** A click on the next arrow or a slide dot shows another slide, but no key does. Keyboard users only ever see the first slide.
- **The slide picker marks the wrong slide.** The dots mark the current slide with `aria-current`, `aria-selected` or `aria-pressed`, but that mark doesn't follow the slide that is shown. Screen reader users hear that slide 1 is current while slide 2 is on screen.

The engine finds carousels by `aria-roledescription="carousel"`, or by the markup of common carousel libraries (Bootstrap, Swiper, Slick, Splide, Glide, Flickity, Owl, Keen, Embla). A carousel needs at least two slides, and a next control or slide pickers. Cloned slides that libraries add for looping are left out.

On a fresh page each time:

1. **Read.** The engine finds which slide is shown (the visible, opaque slide that covers the most of the carousel's box) and which picker is marked current.
2. **Click.** It clicks the next control, else the picker of another slide, waits for the transition, and reads again.
3. **Keys.** If the click changed the slide, it tries the keyboard: Enter, then Space, on the same control (when it can take focus), then Right Arrow from that control or from the carousel.

While it tests, requests other than GET are blocked and navigations are stopped, and cookies and storage are put back.

## Who it affects

Keyboard-only and switch users can't get past the first slide, so offers, news and products on the other slides are out of their reach. Screen reader users are told the wrong slide is current, so they can't tell where they are in the set.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): a click changed the slide, and neither Enter nor Space on its control nor Right Arrow did. The engine measures it by pressing the keys.
- `violation`, WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): there is one picker per slide and the pickers carry an ARIA state. Either at load they mark another slide than the one shown, or after the slide changes they still mark the old slide (or none). With one picker per slide, the mapping is certain.

Not reported here, so nothing is reported twice:

- auto-rotation with no pause or stop control (2.2.2): [`visual/motion-without-pause`](../visual/motion-without-pause.md);
- links in hidden slides that still take focus: [`keyboard/focus-invisible-run`](../keyboard/focus-invisible-run.md);
- each arrow or dot that a click works but nothing can focus: [`keyboard/click-not-focusable`](../keyboard/click-not-focusable.md), next to the carousel-level finding here;
- slide pickers built as tabs (`role="tab"`): [`widgets/tabs-selected-state`](tabs-selected-state.md).

The engine doesn't yet check whether auto-rotation stops when keyboard focus enters the carousel. That needs a controlled clock shared between engines.

## How to fix

Follow the ARIA Authoring Practices [carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/). Use native buttons for previous, next and the slide pickers, and move `aria-current` with the slide:

```html
<section aria-roledescription="carousel" aria-label="Featured trips">
  <div aria-live="polite">
    <div role="group" aria-roledescription="slide" aria-label="1 of 3">…</div>
    <div role="group" aria-roledescription="slide" aria-label="2 of 3" hidden>…</div>
  </div>
  <button type="button">Previous trip</button>
  <button type="button" aria-current="true">Trip 1</button>
  <button type="button">Trip 2</button>
  <button type="button">Next trip</button>
</section>
<script>
  const show = (i) => {
    slides.forEach((s, n) => (s.hidden = n !== i));
    dots.forEach((d, n) =>
      n === i ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current'),
    );
  };
</script>
```

If the carousel rotates by itself, add a button that stops it, first in the carousel's Tab order, and stop rotating while keyboard focus is inside it.

## Examples

- Barrier: [`fixtures/site/widgets/carousel-keyboard.html`](../../../fixtures/site/widgets/carousel-keyboard.html): `<div>` arrows a click works but no key does, and a review picker whose `aria-current` stays on the first review.
- Correct pattern: [`fixtures/site/widgets/carousel-keyboard-ok.html`](../../../fixtures/site/widgets/carousel-keyboard-ok.html)
