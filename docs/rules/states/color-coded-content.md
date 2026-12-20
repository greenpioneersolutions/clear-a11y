---
id: states/color-coded-content
title: Content told apart by colour alone
engine: engine-states
wcag: [1.4.1, 1.3.3]
tier: needs-review
---

# Content told apart by colour alone

**Rule:** `states/color-coded-content` · **WCAG:** 1.4.1, 1.3.3 · **Tier:** `needs-review` · **Engine:** `engine-states`

## What it catches

Text that refers to content by its colour, when only colour shows which content it means. The states engine reads the page as it loads and looks for two patterns.

**A colour-coded list.** A list whose items differ only by colour, next to text that names those colours. The GDS test page "colour alone is used to convey content" is the model: a sentence says the green mushrooms are safe and the red ones will kill you, and the list items are only red or green. A list is reported when:

- its items fall into 2 to 6 groups by look, and each group differs from the largest one only by its text or background colour (no icon, marker, weight, underline or other cue);
- the text just before the list (up to two elements) or just after it (one element) uses the name of a group's colour: red, green, blue, yellow, orange, purple, pink, brown and their common variants ("amber", "teal");
- the items of that group don't say the colour themselves.

A difference in lightness doesn't help here: people have to know which colour is which, and [Understanding 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) says that needs a cue besides colour whatever the contrast. Lists in navigation, in code and lists with a selected item (see [`states/selected-color-only`](selected-color-only.md)) are skipped.

**An instruction that names a control by its colour.** A sentence such as `press the green button` or `click the red link`: an action word (click, press, tap, select, choose, use, follow and a few more), then within four words a colour word followed by "button", "link", "tab" or "option". It is reported when the page has a visible control of that kind in that colour (its text or its background) and the sentence doesn't also give the control's name. Words shown as code are left out, so documentation that quotes such an instruction isn't reported. This is the "instructions that only refer to color" part of failure [F13](https://www.w3.org/WAI/WCAG22/Techniques/failures/F13), which fails both 1.3.3 and 1.4.1. [SC 1.3.3](https://www.w3.org/WAI/WCAG22/Understanding/sensory-characteristics.html) names colour among the sensory characteristics instructions must not rely on alone, and points to 1.4.1 for the rest, so the rule cites both. No other rule checks 1.3.3 yet. Instructions that rely on shape, size or position ("the round button on the right") aren't checked here.

The colour words are English. Other languages are planned.

## Tier

`needs-review`. The engine finds the pattern but can't read what the colour means: the same information may be in a table, a legend or a heading the engine doesn't connect with the list. The finding asks whether someone who doesn't see colour can tell which items or which control the text means. The AI judge `ai/color-only` can weigh in when an AI provider is set up, but an AI verdict is capped at `likely`.

## Who it affects

People with colour blindness, people with low vision or using high contrast modes, anyone on a monochrome screen, and screen reader users, who hear the items or the button without their colour.

## How to fix

Put the information in text, and keep the colour as an extra cue:

- label the items ("Amanita (poisonous)") or group them under headings ("Safe to eat", "Poisonous");
- add an icon or a pattern with a text alternative;
- refer to controls by their name, not their colour: `press Pay now`, or `press Pay now (the green button)`.

```html
<p>Mushrooms marked "poisonous" will kill you. The others are OK to eat.</p>
<ul>
  <li class="poisonous">Amanita (poisonous)</li>
  <li class="safe">Chanterelle</li>
</ul>
```

## Evidence

`evidence.data.kind` is `list` or `instruction`.

- For a list: the colour names found in the text (`named`), the matching `groups` (colour, hue name, count, sample texts and selectors) and the `nearbyText`.
- For an instruction: the `phrase`, the colour names it uses (`hues`) and the `controls` it seems to mean, with their colours.

`evidence.screenshot` is a crop of the list or text block in colour, with the same crop in grayscale to its right, so a reviewer sees what a person who sees no colour sees (`evidence.data.screenshotGrayscale` is `true`). See [grayscale evidence](chart-color-only.md#grayscale-evidence).

## Examples

- Barrier: [`fixtures/site/states/color-coded-content.html`](../../../fixtures/site/states/color-coded-content.html)
- Correct pattern: [`fixtures/site/states/color-coded-content-ok.html`](../../../fixtures/site/states/color-coded-content-ok.html)
