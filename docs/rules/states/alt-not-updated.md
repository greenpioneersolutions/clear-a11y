---
id: states/alt-not-updated
title: Alt text not updated when the image changes
engine: engine-states
wcag: [1.1.1]
tier: needs-review
---

# Alt text not updated when the image changes

**Rule:** `states/alt-not-updated` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-states`

## What it catches

Pressing a control (a gallery's "Back view", a carousel's "Next", a colour swatch, a tab) swaps an image for a different picture, but the image keeps the alt text of the first one:

```html
<img id="photo" src="jacket-front.jpg" alt="Waxed cotton jacket, front, zipped" />
<button type="button" onclick="photo.src = 'jacket-back.jpg'">Back view</button>
```

After the press, sighted people see the back of the jacket, and screen reader users are still told it is the front. This is the failure W3C describes as [F20](https://www.w3.org/WAI/WCAG22/Techniques/failures/F20) ("not updating text alternatives when changes to non-text content occur"). A scan of the page as it loads can't see it: the alt text is fine until someone presses the button.

## How it's measured

The state explorer takes the buttons, tabs and toggles it found on the page, and keeps those that sit near an image with alt text: within four levels of the control there is a visible `img` with non-empty alt that isn't inside a link or button. It leaves out:

- controls whose name says they pause or play an animation ("Pause", "Play", "Stop animation"): pausing rightly shows a still frame of the same picture;
- controls that open a popup (`aria-haspopup`);
- controls in a wrapper that also holds a landmark (`main`, `nav`, `header`, `footer`, `aside`) or a dialog: that is a page or app shell, and its toolbar buttons ("Search", "Menu") open something else.

For each of up to 6 such controls, on a freshly loaded page, it records every image's source and alt text, presses the control, and reads them again. It reports an image that:

1. was visible, on screen and loaded before the press, and is still visible after it;
2. now shows a different picture: another file, not a responsive copy of the same one (`shoe-800w.jpg` and `shoe@2x.jpg` are the same picture) and not a still frame (`still`, `poster`, `paused` in the file name);
3. kept exactly the same alt text.

A lazy image that loads its real source is not a new picture, because it hadn't loaded before the press. The [route guard](../../../packages/engines/states/README.md#safety-model) stays installed while it presses, and controls with destructive names are never pressed.

## Who it affects

Screen reader and braille display users are told what the first picture showed while everyone else sees the new one. On a product page, they may choose a colour or style they never heard described.

## Tier

`needs-review`. Some alt text rightly stays the same when the picture changes: a general description that fits both pictures ("Waxed cotton jacket" for the front and the back), or a picture that changes only slightly. [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) asks for a text alternative that serves the equivalent purpose, and only a person can compare the new picture with the old words. It asks: "After pressing …, the image shows a different picture and its alt text is still …. Does that alt text describe the new picture?"

## Evidence

`evidence.data` has the control pressed (`control`), the alt text (`alt`) and the image source before and after the press (`srcBefore`, `srcAfter`; long `data:` URIs are shortened).

## How to fix

Update the alt text in the same script that changes the picture:

```js
button.addEventListener('click', () => {
  photo.src = 'jacket-back.jpg';
  photo.alt = 'Waxed cotton jacket, back, with a storm flap';
});
```

Or keep one image element per picture, each with its own alt text, and show or hide them.

## Examples

- Barrier: [`fixtures/site/states/alt-not-updated.html`](../../../fixtures/site/states/alt-not-updated.html)
- Correct pattern: [`fixtures/site/states/alt-not-updated-ok.html`](../../../fixtures/site/states/alt-not-updated-ok.html)
