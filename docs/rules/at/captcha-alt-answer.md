---
id: at/captcha-alt-answer
title: CAPTCHA image's alt text may give the answer
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# CAPTCHA image's alt text may give the answer

**Rule:** `at/captcha-alt-answer` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A home-grown CAPTCHA image (see [CAPTCHA and sign-in](captcha.md)) whose alt text is a short, random-looking string: 3 to 12 letters and digits with no spaces, mixing letters and digits (`x7K9pQ`), mixing upper and lower case (`kPqRt`), or four or more letters with no vowel (`bkrtz`). That is most likely the answer itself. Ordinary words (`Code`, `CAPTCHA`) and phrases are not reported here.

An answer in the alt text lets any bot through, and it still doesn't say what the image is for, which 1.1.1's CAPTCHA exception asks for ([G143](https://www.w3.org/WAI/WCAG22/Techniques/general/G143)).

## Who it affects

Screen reader users hear a string of letters with no idea that it is a security check. The site owner loses the protection the CAPTCHA was meant to give.

## Tier

`needs-review`. A random-looking string may be a reference code rather than the answer; only a person can tell. The question: "The alt text of this CAPTCHA image is a short, random-looking string. Is it the answer to the CAPTCHA?"

## Evidence

`evidence.html` is the image. `evidence.data.captcha` lists the CAPTCHA (challenge, form, purpose text read, alternatives found).

## How to fix

Describe the purpose, not the content:

```html
<!-- before -->
<img src="/captcha/x7K9pQ.png" alt="x7K9pQ" />

<!-- after: the file name no longer carries the answer either -->
<img
  src="/captcha/challenge.png"
  alt="CAPTCHA security check: type the characters in this image."
/>
```

## Examples

- Barrier: [`fixtures/site/at/captcha-alt-answer.html`](../../../fixtures/site/at/captcha-alt-answer.html)
- Correct pattern: [`fixtures/site/at/captcha-purpose-missing-ok.html`](../../../fixtures/site/at/captcha-purpose-missing-ok.html)
