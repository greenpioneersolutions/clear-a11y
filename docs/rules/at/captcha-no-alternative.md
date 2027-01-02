---
id: at/captcha-no-alternative
title: CAPTCHA image has no audio or other alternative
engine: engine-at
wcag: [1.1.1]
tier: likely
---

# CAPTCHA image has no audio or other alternative

**Rule:** `at/captcha-no-alternative` · **WCAG:** 1.1.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A home-grown CAPTCHA image or image-selection check (see [CAPTCHA and sign-in](captcha.md)) with nothing next to it for people who can't see it. 1.1.1's CAPTCHA exception asks for another form of the CAPTCHA that uses a different sense ([G144](https://www.w3.org/WAI/WCAG22/Techniques/general/G144)).

engine-at looks in the CAPTCHA's form (or, outside a form, its section) for:

- an `<audio>` element;
- a button or link named with audio, listen, hear, play, sound or spoken ("Play audio challenge");
- a button or link that offers another way: "Can't see the image?", "another way", "contact us", "call us", "accessibility help".

When none is there, it reports the CAPTCHA.

## Who it affects

Blind and low-vision users can't solve an image they can't see, so they can't send the form at all: a contact message, a comment, a sign-up or a sign-in.

## Tier

`likely`. The alternative might sit elsewhere on the site (a phone line on the contact page), which a person can confirm. See [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html).

## Evidence

`evidence.html` is the image. `evidence.data.captcha.alternatives` is `["none found"]`; the rest of `evidence.data.captcha` lists the challenge, form and purpose text.

## How to fix

Offer an audio version next to the image and a way to reach a person. An audio CAPTCHA alone still leaves out deafblind users, so keep the human route too:

```html
<img src="/captcha.php" alt="CAPTCHA security check: type the characters in this image." />
<button type="button">Play audio challenge</button>
<p><a href="/contact">Can't see the image? Contact us another way</a></p>
```

## Examples

- Barrier: [`fixtures/site/at/captcha-no-alternative.html`](../../../fixtures/site/at/captcha-no-alternative.html), [`fixtures/site/at/captcha-purpose-missing.html`](../../../fixtures/site/at/captcha-purpose-missing.html)
- Correct pattern: [`fixtures/site/at/captcha-no-alternative-ok.html`](../../../fixtures/site/at/captcha-no-alternative-ok.html), [`fixtures/site/at/captcha-purpose-missing-ok.html`](../../../fixtures/site/at/captcha-purpose-missing-ok.html)
