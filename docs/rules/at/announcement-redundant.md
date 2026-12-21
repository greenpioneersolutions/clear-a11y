---
id: at/announcement-redundant
title: Screen readers say the same thing twice, or at length
engine: engine-at
wcag: [1.1.1, 2.4.4]
tier: needs-review
---

# Screen readers say the same thing twice, or at length

**Rule:** `at/announcement-redundant` · **WCAG:** 1.1.1, 2.4.4 · **Tier:** `needs-review` · **Engine:** `engine-at` (virtual screen reader)

## What it catches

What the virtual screen reader says, checked for repeats:

- **Doubled name** (1.1.1): a link or button announced with the same words twice, "link, Basket Basket": an icon whose alt text repeats the text next to it.
- **Repeated alt text** (1.1.1): an image whose alt text is said again by the text right after it, "image, Jane Doe" then "Jane Doe".
- **Verbose name** (2.4.4): a link or button whose name is longer than 25 words, usually a whole card wrapped in one link.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

Where the model says more than real screen readers do, engine-at corrects the reading first. The virtual reader speaks a `<button>` element's `value` after its name ("button, Cancel, cancel"), but real screen readers don't: only `<input type="button">`, `"submit"` and `"reset"` use their value as the name. So a dialog form's `<button type="submit" value="cancel">Cancel</button>` is read as "button, Cancel" and is not a doubled name.

## Who it affects

Screen reader users hear every repeat on every visit. Doubled names also make lists of links slower to scan, and a 40-word link name hides what the link does.

## Tier

`needs-review`: repeats waste time but are not always a failure. [Technique H2](https://www.w3.org/WAI/WCAG22/Techniques/html/H2) (combining an image and text in one link) and [Understanding 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) say an image that only repeats nearby text should be decorative; a person confirms the image adds nothing.

## How to fix

```html
<!-- before -->
<a href="/basket"><img src="basket.svg" alt="Basket" /> Basket</a>
<img src="jane.jpg" alt="Jane Doe" />
<p>Jane Doe</p>
<!-- after -->
<a href="/basket"><img src="basket.svg" alt="" /> Basket</a>
<img src="jane.jpg" alt="Jane at her workbench" />
<p>Jane Doe</p>
```

## Examples

- Barrier: [`fixtures/site/at/announcement-redundant.html`](../../../fixtures/site/at/announcement-redundant.html)
- Correct pattern: [`fixtures/site/at/announcement-redundant-ok.html`](../../../fixtures/site/at/announcement-redundant-ok.html), and the dialog's `<button value="cancel">Cancel</button>` in [`fixtures/site/states/context-change-on-input-dialog-ok.html`](../../../fixtures/site/states/context-change-on-input-dialog-ok.html)
