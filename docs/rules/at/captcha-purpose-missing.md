---
id: at/captcha-purpose-missing
title: CAPTCHA image's text alternative doesn't say what it is for
engine: engine-at
wcag: [1.1.1]
tier: likely
---

# CAPTCHA image's text alternative doesn't say what it is for

**Rule:** `at/captcha-purpose-missing` · **WCAG:** 1.1.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A home-grown CAPTCHA image, or an image-selection check, whose text alternative says nothing about being a CAPTCHA or a security check: `alt="Distorted characters"`, `alt="Code"`. WCAG 1.1.1 has an exception for CAPTCHAs: the text alternative doesn't have to give the answer (it mustn't), but it must still say what the image is and what it is for ([technique G143](https://www.w3.org/WAI/WCAG22/Techniques/general/G143)).

engine-at recognizes a home-grown CAPTCHA on the host page only (see [CAPTCHA and sign-in](captcha.md)): an `img`, `canvas` or `svg` whose id, class or name says "captcha" next to a text field, or whose address or alt says "captcha" next to a field that asks for the characters shown. It then reads the image's text alternative (`alt`, `aria-label`, `aria-labelledby` or `title`; for an image-selection check, its legend and instructions) and looks for words such as CAPTCHA, verification, security check, "prove you're human" or "not a robot".

Left out:

- An image with no text alternative at all: axe's [`static/image-alt`](../static/image-alt.md) reports it as a `violation`.
- An alt text that looks like the answer ("x7K9pQ"): [`at/captcha-alt-answer`](captcha-alt-answer.md) asks about it instead.
- The word "captcha" in a product photo's file name or in ordinary page text: neither makes a CAPTCHA.

## Who it affects

Screen reader users hear "Distorted characters" and don't know they are being asked to prove they are human, or that they should look for an audio version or another way. People whose images don't load see the same words.

## Tier

`likely`. The purpose may be clear from the words around the image, which a person can confirm. See [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) and the W3C note [Inaccessibility of CAPTCHA](https://www.w3.org/TR/turingtest/).

## Evidence

`evidence.html` is the image. `evidence.data.captcha` is the CAPTCHA as the inventory lists it: `challenge` (`text` or `image-selection`), `signals` (what matched), `form`, `signIn`, `purposeText` (the text alternative read) and `alternatives` (what was found next to it, or `none found`).

## How to fix

Say what the image is for, never its characters, and point to the other way past it:

```html
<img
  src="/captcha.php"
  alt="CAPTCHA security check: type the characters in this image. An audio version is below."
/>
<button type="button">Play audio challenge</button>
```

Better still, drop the puzzle: rate limits, a hidden honeypot field or a risk check on the server stop most bots without asking people anything.

## Examples

- Barrier: [`fixtures/site/at/captcha-purpose-missing.html`](../../../fixtures/site/at/captcha-purpose-missing.html)
- Correct pattern: [`fixtures/site/at/captcha-purpose-missing-ok.html`](../../../fixtures/site/at/captcha-purpose-missing-ok.html)
