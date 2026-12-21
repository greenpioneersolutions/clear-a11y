---
id: visual/zoom-shortcut-blocked
title: Page cancels the browser's zoom shortcuts
engine: engine-visual
wcag: [1.4.4]
tier: needs-review
---

# Page cancels the browser's zoom shortcuts

**Rule:** `visual/zoom-shortcut-blocked` · **WCAG:** 1.4.4 · **Tier:** `needs-review` · **Engine:** `engine-visual`

## What it catches

A script that cancels the browser's zoom-in shortcuts for the whole page: Ctrl or Cmd with `+` (or `=`), and Ctrl with the mouse wheel, which is also what a trackpad pinch sends. Pages do this to "keep the layout pixel perfect", or with a `keydown` handler that calls `preventDefault()` on every key it sees.

## Who it affects

People with low vision who zoom with the keyboard or a pinch. Pressing the keys does nothing, and many people don't know the browser menu has its own zoom control.

## How it's measured

In the page's own state, after every other visual check, the engine sends the zoom-in shortcuts to the page as synthetic events on `<body>`: `keydown` (and `keyup`) for Ctrl and Cmd with `=` and `+`, and Ctrl with the number pad's `+`, then a Ctrl + wheel-up event. It reports the ones a script cancelled with `preventDefault()`. Zoom-out shortcuts aren't checked: 1.4.4 is about making text bigger.

Only listeners on the window, the document or `<body>` see these events, so a map or a drawing canvas that zooms itself while the pointer is over it isn't reported. Wheel listeners on the window, the document and `<body>` are passive unless the page asks otherwise (`{ passive: false }`), and then can't cancel anything, just as with a real zoom gesture. The check is one page evaluation and takes a few milliseconds.

It is `needs-review`, not `violation`: browser zoom from the menu still works, so the text can still be enlarged, and an app may use the keys for a zoom of its own. The question asks whether the page enlarges its text to at least 200% another way when people press the keys.

**Limits.** A script that checks `event.isTrusted` ignores synthetic events and isn't seen. Safari's own pinch events (`gesturestart`) aren't sent, because the engine runs in Chromium.

## How to fix

Leave the zoom shortcuts to the browser:

```js
// Before: zoom blocked everywhere
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '0'].includes(e.key)) e.preventDefault();
});
window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });

// After: only the map handles Ctrl + wheel, and only while the pointer is over it
map.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomMap(e.deltaY);
  },
  { passive: false },
);
```

If the page needs its own zoom, only cancel the event while the pointer or focus is on that component.

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized without assistive technology up to 200 percent without loss of content or functionality. The Understanding document puts the author's part this way: create content "that does not prevent the user agent from scaling the content effectively".

## Examples

- Barrier: [`fixtures/site/visual/zoom-shortcut-blocked.html`](../../../fixtures/site/visual/zoom-shortcut-blocked.html) (a dashboard that cancels Ctrl/Cmd + `+` and Ctrl + wheel everywhere)
- Correct pattern: [`fixtures/site/visual/zoom-shortcut-blocked-ok.html`](../../../fixtures/site/visual/zoom-shortcut-blocked-ok.html) (a map that zooms itself only under the pointer)

A `<meta name="viewport">` that turns off pinch zoom is reported by `static/meta-viewport` (axe-core) and [`static/meta-viewport-zoom-blocked`](../static/meta-viewport-zoom-blocked.md).
