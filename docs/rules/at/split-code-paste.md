---
id: at/split-code-paste
title: Split code boxes don't take a pasted code
engine: engine-at
wcag: [3.3.8]
tier: likely
---

# Split code boxes don't take a pasted code

**Rule:** `at/split-code-paste` · **WCAG:** 3.3.8 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A one-time code split into one box per character (4 to 12 one-character boxes that are named as a code or take only digits) where no box has `autocomplete="one-time-code"` and a pasted code doesn't fill the boxes. On a fresh load, engine-at pastes a made-up code as long as the group into the first box. The paste is a synthetic, cancelable `paste` event carrying the code, followed by what a browser does when the page doesn't cancel it (the text goes into the box, cut to its `maxlength`, and an `input` event fires). It then counts the boxes that hold a character. Fewer than all of them is failure [F109](https://www.w3.org/WAI/WCAG22/Techniques/failures/F109).

What the probe never does:

- It never submits. While it pastes, the page's forms can't submit (submit events are cancelled, `submit()` and `requestSubmit()` do nothing), requests other than GET are refused, and the page is loaded again afterwards. A page that sends the code as soon as the last box fills sends nothing.
- It never touches boxes in or near a CAPTCHA, or in a form that holds one.

## Who it affects

- People who copy the code from a text message, an email or an authenticator app must read it and type it box by box. That is a transcription test, which 3.3.8 does not allow without a mechanism that helps.
- People with memory, dyslexia, dyscalculia or motor disabilities make mistakes or run out of time.

## Tier

`likely`. A page can spread a pasted code in a way a synthetic paste doesn't trigger, and another sign-in method may be on the page. See [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## How to fix

Use one field for the whole code. If the design needs boxes, put `autocomplete="one-time-code"` on the first box and spread a pasted code across all of them:

```js
boxes[0].addEventListener('paste', (event) => {
  const code = (event.clipboardData?.getData('text') ?? '').replace(/[^0-9]/g, '');
  if (!code) return;
  event.preventDefault();
  boxes.forEach((box, i) => {
    box.value = code.charAt(i);
  });
});
```

## Examples

- Barrier: [`fixtures/site/at/split-code-paste.html`](../../../fixtures/site/at/split-code-paste.html)
- Correct pattern: [`fixtures/site/at/split-code-paste-ok.html`](../../../fixtures/site/at/split-code-paste-ok.html) (a pasted code fills every box)
- Correct pattern: [`fixtures/site/at/split-code-one-time-code-ok.html`](../../../fixtures/site/at/split-code-one-time-code-ok.html) (`autocomplete="one-time-code"` on the first box)

See also [CAPTCHA and sign-in](captcha.md#sign-in-without-a-captcha).
