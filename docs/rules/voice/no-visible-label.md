---
id: voice/no-visible-label
title: 'Icon-only control: no visible label to say'
engine: engine-voice
wcag: [2.4.6]
tier: needs-review
---

# Icon-only control: no visible label to say

**Rule:** `voice/no-visible-label` · **WCAG:** 2.4.6 · **Tier:** `needs-review` · **Engine:** `engine-voice`

## What it catches

A button, link, tab or menu item that shows only an icon (or a single character such as "×"), has an accessible name, and whose name is not a word people commonly use for an icon. A voice control user sees a ruler and has to guess whether to say "click ruler", "click sizes" or "click size guide", or fall back to "show numbers". The finding gives the control's number in that overlay.

Names that use a conventional icon word are not reported, because people say those words for those icons: close, dismiss, clear, cancel, menu, search, home, back, next, previous, play, pause, mute, settings, account, profile, cart, basket, share, print, download, delete, edit, add, more, expand, zoom, bold, italic, underline, help, info, notifications, refresh, filter, sort, copy, undo, redo, send, attach, like, favourite, bookmark, save, calendar, email, phone, map, language, theme, logo, and common brand icons (GitHub, LinkedIn, YouTube...). The full list is `CONVENTIONAL_ICON_WORDS` in `packages/engines/voice/src/rules/no-visible-label.ts`.

Controls with no accessible name are left to axe-core's `button-name` and `link-name`.

Text a voice user can read and say is not an icon, even when it is one character or a picture:

- **A digit**, such as a page number ("click 2") or a calendar day.
- **A letter the name says**, such as the "B" link of an A to Z index named "B". A letter the name doesn't say (an "i" named "Pricing details") reads as a symbol, so it is still asked about.
- **A picture shaped like a line of words**: the control's only content is one image at least twice as wide as tall, 12 to 100 CSS px tall and at least 40 px wide, such as a "Submit" image button, a navigation link drawn as a graphic, or a logo. Icons are about square. The person reads the words in the picture and says them. Whether the name matches those words is a 2.5.3 question (`voice/no-match` and `at/label-in-name` when the words are known), and whether the words should be real text is a 1.4.5 question ([`at/image-of-text`](../at/image-of-text.md)). The engine reads the picture's shape, not its pixels, so a wide picture with no words in it (a decorative strip) is not asked about either.

A control hidden as a whole until it takes focus, such as a skip link moved above the page or clipped by its own `clip`, is not icon-only: it shows its text once it is on screen, and that text is its label.

The browser's own controls inside native elements (the buttons of `<video controls>`, the picker button of a date or time input) are not reported: they live in the browser's own shadow root, so the page can't change them.

## Who it affects

Voice control users, who have to guess or count. People with cognitive disabilities also benefit from text next to an unfamiliar icon.

## Tier

`needs-review`: whether this icon makes its name obvious is a judgment call; the finding asks a person.

### Why 2.4.6 and not 2.5.3

[Understanding 2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) only applies to controls that show text, so an icon-only control cannot fail it, and counting these findings under 2.5.3 made that criterion's numbers mean something else. The icon is the control's label, and whether a label tells people what the control does is what [2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) asks. So this rule reports under 2.4.6, still as a question for a person ([decision of 19 December 2026](../../decisions/2026-12-19-icon-only-controls-under-2-4-6.md), #205).

## How to fix

Show a short text label next to the icon and let it be the accessible name:

```html
<!-- before -->
<button aria-label="Size guide"><svg aria-hidden="true">…ruler…</svg></button>
<!-- after -->
<button><svg aria-hidden="true">…ruler…</svg> Size guide</button>
```

## Examples

- Barrier: [`fixtures/site/voice/no-visible-label.html`](../../../fixtures/site/voice/no-visible-label.html)
- Correct pattern (a labelled icon, a conventional icon, a skip link hidden until it takes focus): [`fixtures/site/voice/no-visible-label-ok.html`](../../../fixtures/site/voice/no-visible-label-ok.html)
- Correct pattern (an A to Z index of single-letter links, and page numbers): [`fixtures/site/voice/no-visible-label-letters-ok.html`](../../../fixtures/site/voice/no-visible-label-letters-ok.html)
- Correct pattern (logo links whose pictures show their names): [`fixtures/site/voice/no-visible-label-pictures-ok.html`](../../../fixtures/site/voice/no-visible-label-pictures-ok.html)
- Correct pattern (native date and time inputs): [`fixtures/site/at/native-date-time-inputs-ok.html`](../../../fixtures/site/at/native-date-time-inputs-ok.html)
