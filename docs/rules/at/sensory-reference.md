---
id: at/sensory-reference
title: Instructions that rely on position, shape or sound
engine: engine-at
wcag: [1.3.3]
tier: needs-review
---

# Instructions that rely on position, shape or sound

**Rule:** `at/sensory-reference` · **WCAG:** 1.3.3 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Text that tells people where something is, or what it looks or sounds like, and nothing else: `Use the green arrow on the right to continue`, `Press the round button`, `When you hear the beep, start speaking`. Someone who can't see the layout or hear the sound can't tell what the text means. This is failure [F14](https://www.w3.org/WAI/WCAG22/Techniques/failures/F14) (identifying content only by its shape or location) and [F26](https://www.w3.org/WAI/WCAG22/Techniques/failures/F26) (a graphical symbol alone conveys the information).

engine-at reads the visible text of paragraphs, list items, table cells, captions, labels and legends and looks for three kinds of phrase:

- **Position.** `on the right`, `on the far left`, `to the left of`, `in the left column`, `in the right-hand panel`, `in the top right corner`, `at the bottom-left`, `in the sidebar`.
- **Shape and size.** "The", "this" or "that", then a shape or size word, then within two words a thing on the page: `the round button`, `the large green icon`, `the triangle menu`. A shape on its own after a place or an action: `underneath the star`, `tap the arrow`.
- **Sound.** `when you hear the beep`, `listen for a chime`, `after the tone`.

A position, shape or size phrase counts only when it is an instruction (an action word such as click, press, tap, select, choose, find, look, see, enter or use, or the word "you", within ten words before it) or when it describes a noun just before it (`The artist on the right won the Album of the year`). Sound phrases always count.

A sentence is not reported when it works without the cue:

- It also says the name of a heading, button, link, image, frame or field label elsewhere on the page: `Use the Continue button (the green arrow on the right)` next to a Continue button, or `Find the menu on the right` next to a heading "Menu".
- The shape or size word is in the thing's own name: `Click the round button` with a button named "Round button", or `the wide image` with alt text "Wide photo of…".
- It points at a landmark the page has only one of: `the navigation on the right` with one `<nav>`, or `the sidebar` with one `<aside>`. Screen reader users can jump straight to it.

Left out on purpose:

- **"Above" and "below".** They also describe reading order, which [Understanding 1.3.3](https://www.w3.org/WAI/WCAG22/Understanding/sensory-characteristics.html) accepts: `see the opening times below` is fine.
- **Colour.** Instructions that name a control by its colour are [`states/color-coded-content`](../states/color-coded-content.md).
- **Idioms and directions.** `on the right track`, `the right answer`, `swipe to the left`, `on your left` (directions in a building).
- **Descriptions.** `a grayscale copy on the right` or `the cells to the right of a row header` describe something; they don't tell people where to find it.
- **Examples.** Words in `<code>`, `<kbd>`, `<samp>` or `<pre>`, and words in double quotation marks, are quoted examples, as on this page.
- **Other languages.** Only English text is read (no `lang`, or a `lang` starting with `en`).

One finding per text block, and at most ten per page.

## Who it affects

- Blind and low-vision screen reader users hear the words, but not the position or the shape they rely on.
- People who zoom in or use a phone see a layout that has reflowed: the button "on the right" may now be under the text.
- People who are deaf or hard of hearing, or who have the sound off, don't hear the beep.
- People with some cognitive disabilities find "the round button" harder to match than a button's name.

## Tier

`needs-review`, always. Only a person can tell whether the rest of the page already makes the reference clear, for example a step number or a label the sentence doesn't repeat. [Understanding 1.3.3](https://www.w3.org/WAI/WCAG22/Understanding/sensory-characteristics.html) allows a position or shape as long as the instruction doesn't rely on it alone. The question asks whether someone who can't see (or hear) the cue can still tell what the text means.

## Evidence

`evidence.html` is the text block. `evidence.data.kind` is `location`, `shape`, `size` or `sound`; `evidence.data.cue` is the sensory word (`right`, `round`, `beep`), `evidence.data.phrase` the phrase found, `evidence.data.sentence` the sentence, `evidence.data.noun` the thing it points at when the sentence says (`menu`, `button`), and `evidence.data.place` the part of the layout it names (`column`, `corner`, `sidebar`).

## How to fix

Say the name of the thing, the same words people see on it or hear for it. Keep the position or shape as an extra hint if it helps:

```html
<!-- before -->
<p>Use the green arrow on the right to continue.</p>
<button type="button" aria-label="Next step"><svg aria-hidden="true">…</svg></button>

<!-- after -->
<p>Select Next step (the green arrow on the right) to continue.</p>
<button type="button" aria-label="Next step"><svg aria-hidden="true">…</svg></button>
```

For a sound, add something people can see: `When the timer turns red and the message "Time's up" shows, stop writing`. For a region of the page, use its heading or landmark name: `the Related links section`, not `the box on the right`.

## Examples

- Barrier: [`fixtures/site/at/sensory-reference.html`](../../../fixtures/site/at/sensory-reference.html)
- Correct pattern: [`fixtures/site/at/sensory-reference-ok.html`](../../../fixtures/site/at/sensory-reference-ok.html)
