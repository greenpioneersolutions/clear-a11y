---
id: visual/control-text-not-resized
title: Form control text that doesn't grow with the text size
engine: engine-visual
wcag: [1.4.4]
tier: likely
---

# Form control text that doesn't grow with the text size

**Rule:** `visual/control-text-not-resized` · **WCAG:** 1.4.4 · **Tier:** `likely` · **Engine:** `engine-visual`

## What it catches

A page whose text follows the browser's text size setting, with a form field, select or button whose text doesn't: its font size is fixed in `px` or `pt` (`input { font-size: 12pt }`). When people raise the text size, the labels double and the text they type stays small. This is WCAG failure [F80](https://www.w3.org/WAI/WCAG22/Techniques/failures/F80).

## Who it affects

People with low vision who use a larger default text size instead of zoom. They can read the question but not their own answer, or the options in a list.

## How it's measured

The engine reads the computed `font-size` of each text input, `select`, `textarea` and button, and of the page's other text. Then it doubles the browser's default text size through Chromium's own font size setting (CDP `Page.setFontSizes`, the setting people change in the browser) and reads them again.

A control is reported when the page's other text grew (median growth at least 180%) and the control's text grew less than 120%. The median counts each text element once per character of its own text, so it is the growth of most of the page's words, not of most of its elements: one large heading in `rem` on a page in `px` doesn't count as the page's text growing. It is `likely`, not `violation`: browser zoom still enlarges the control, and 1.4.4 can be met by zoom.

Not reported:

- Pages whose own text doesn't follow the setting either (all or mostly `px`). They rely on zoom, which enlarges controls too.
- Controls still at the browser's own control font size (13.33px in Chromium). The browser keeps that size whatever the setting, so every unstyled form would be flagged; the author didn't fix it, and zoom enlarges it.
- Controls whose text is the same size as their parent's, both before and after the change (`font: inherit`, `1em`, `100%`). Their text is as big as the text around them, which is what the fix below asks for. If that surrounding text is fixed in `px`, the container sets the size, not the control, and zoom enlarges both. This rule doesn't report it.

At most 5 findings per page. The screenshot is taken with the larger text size on.

## How to fix

Let form controls inherit the page's text size:

```css
/* Before */
input {
  font-size: 12pt;
}
/* After */
input,
select,
textarea,
button {
  font: inherit;
}
```

`font-size: 1rem` or `100%` also works.

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized without assistive technology up to 200 percent without loss of content or functionality. Failure [F80](https://www.w3.org/WAI/WCAG22/Techniques/failures/F80): text-based form controls don't resize visually when text is resized up to 200%.

## Examples

- Barrier: [`fixtures/site/visual/control-text-not-resized.html`](../../../fixtures/site/visual/control-text-not-resized.html) (email field fixed at 12pt)
- Correct pattern: [`fixtures/site/visual/control-text-not-resized-ok.html`](../../../fixtures/site/visual/control-text-not-resized-ok.html)
