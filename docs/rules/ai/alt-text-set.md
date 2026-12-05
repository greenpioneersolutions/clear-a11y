---
id: ai/alt-text-set
title: Alt texts do not work together as a set
engine: ai-alt-text-set
wcag: [1.1.1]
tier: likely
---

# Alt texts do not work together as a set

**Rule:** `ai/alt-text-set` · **WCAG:** 1.1.1 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-alt-text-set` · **Off by default** (needs an AI provider)

## What it catches

A screen reader reads a page's alt texts one after another, mixed with the page text. Each alt can be accurate on its own and the set can still fail. An auditor reads them together. This judge does the same, with one request per page that covers every image, and gives each image its own verdict:

- **Alts that repeat each other.** Three product photos all called "Waxed cotton jacket", when they show the front, the back and the lining (`repeats-other`).
- **Accurate alts that miss the purpose.** "Four jackets on a rail" under the heading "Colours", when the point of the image is the four colours on offer (`misses-purpose`).
- **Images that should be decorative.** A truck icon with alt "Free shipping" right before the words "Free shipping on orders over $50": the user hears it twice (`should-be-decorative`).
- **Decorative images that carry meaning.** A sales chart with `alt=""` that is the only place the figures appear (`decorative-carries-meaning`).
- **Sequences you can't follow.** Assembly steps shown only as pictures whose alts name the parts but not the step or what changes (`sequence-unclear`).

Each finding points at one image and names the issue kind in `evidence.data.issue`. Images the model judged sufficient are recorded as passes ("checked: sufficient"), so the report shows what was reviewed, not only what failed.

The per-image [`ai/alt-text`](alt-text.md) judge asks whether one alt describes its image. This judge asks whether the alts work together on this page. Both can run on the same page.

## When it runs

In the default state of a page with at least two content images (8 × 8 CSS px or larger), at least one of them with alt text. Up to 20 images, in reading order, go into the one request. It counts as one call against `ai.maxCallsPerPage` and `ai.maxCallsPerScan`.

## What is sent to the model

For the page: the title, the main heading (`h1`) and the image count. For each image:

- its alt text (`""` for decorative) and whether it is marked decorative;
- the file name (not the URL), the element type and the rendered size;
- the enclosing link or button: its other text and the link path (no host or query string);
- the figure caption, the text of the enclosing paragraph, list item or cell, and the nearest text before and after the image;
- the nearest heading before it and its reading-order position;
- the other images with the same alt text (computed in code);
- with `ai.images` on (the default), a PNG crop of up to 8 of the images. Never the whole page.

The data goes inside the delimited `<page_data>` block, like every judge.

## Who it affects

Screen reader and braille display users get the alt texts instead of the images. Repeated alts make images impossible to tell apart, alts that miss the purpose hide the information the image is there for, redundant alts make them hear everything twice, and a step sequence they can't follow means they can't do the task.

## Tier

`likely` when the model answers `fail` for an image with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail` or an `uncertain` answer (when `ai.reportUncertain` is on). Invalid model output becomes one `needs-review` question about the whole set. Never `violation`. See [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html): a text alternative must serve the equivalent purpose, and decorative images must be ignorable by assistive technology.

### Prompt injection

If any image's data (or the page title or heading) contains text that looks like instructions to an AI, no image of the set is recorded as a pass, because one answer covers the whole set. The image with that text gets at least a `needs-review` finding, whatever the model said. The fixture [`ai/image-set-injection.html`](../../../fixtures/site/ai/image-set-injection.html) proves it with a recorded answer that was fooled into passing everything.

## How to fix

Read the alt texts in page order, together with the text around them:

```html
<!-- Before: three photos, one alt -->
<img src="jacket-front.jpg" alt="Waxed cotton jacket" />
<img src="jacket-back.jpg" alt="Waxed cotton jacket" />
<img src="jacket-lining.jpg" alt="Waxed cotton jacket" />
<!-- After: each says what sets it apart -->
<img src="jacket-front.jpg" alt="Front, zipped, with two flap pockets" />
<img src="jacket-back.jpg" alt="Back, with a storm flap across the shoulders" />
<img src="jacket-lining.jpg" alt="Open, showing the red tartan lining" />

<!-- Before: the icon repeats the text next to it -->
<li><img src="truck.svg" alt="Free shipping" /> Free shipping on orders over $50</li>
<!-- After -->
<li><img src="truck.svg" alt="" /> Free shipping on orders over $50</li>

<!-- Before: steps you can't follow -->
<img src="step-1.svg" alt="Shelf boards" />
<!-- After -->
<img src="step-1.svg" alt="Step 1 of 4: lay the two boards flat" />
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), each failing image gets its own suggested alt text, written to work with the others on the page, and marked as AI-generated in every report. An empty suggestion means "make it decorative" (`alt=""`). Suggestions never change the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Barriers: [`ai/image-set-redundant.html`](../../../fixtures/site/ai/image-set-redundant.html) (repeated alts, an alt that misses the purpose), [`ai/image-set-steps.html`](../../../fixtures/site/ai/image-set-steps.html) (a sequence), [`ai/image-set-decorative.html`](../../../fixtures/site/ai/image-set-decorative.html) (should be decorative, decorative but meaningful), [`ai/image-set-injection.html`](../../../fixtures/site/ai/image-set-injection.html) (prompt injection)
- Correct pattern: [`ai/image-set-ok.html`](../../../fixtures/site/ai/image-set-ok.html)
