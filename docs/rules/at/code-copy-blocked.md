---
id: at/code-copy-blocked
title: Code shown on screen can't be copied
engine: engine-at
wcag: [3.3.8]
tier: needs-review
---

# Code shown on screen can't be copied

**Rule:** `at/code-copy-blocked` · **WCAG:** 3.3.8 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A sign-in code shown on the page that people can't copy: a verification or pairing code, backup or recovery codes, or an authenticator setup key. A text counts as a code when it is 4 to 40 letters and digits (single spaces or dashes between groups allowed) with at least one digit, and the heading, label or region around it uses sign-in words such as "verification code", "backup codes", "setup key", "authenticator" or "two-factor". It is reported when:

- it or an element around it has `user-select: none`; or
- a cancelable `copy` event dispatched on it (a synthetic event, on a fresh load) is cancelled and the page puts nothing on the clipboard instead.

A copy handler that cancels the browser's copy but puts the code on the clipboard itself is fine. Codes in or near a CAPTCHA are never touched.

## Who it affects

- People must read the code and retype it in another app or device, a transcription test that 3.3.8 does not allow without a mechanism that helps.
- People with dyslexia, memory or motor disabilities make mistakes, and screen reader users hear it character by character.

## Tier

`needs-review`. The page may offer another way to copy or send the code, such as a Copy button or a QR code, which a person checks. See [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## How to fix

Let people select and copy the code: remove `user-select: none` and any `copy` handler that cancels the event. A Copy button next to it helps too.

```html
<!-- No user-select: none on it or around it, and no copy handler that cancels the event. -->
<p id="setup-key" class="key">{{ setupKey }}</p>
<button type="button" id="copy-key">Copy setup key</button>
```

## Examples

- Barrier: [`fixtures/site/at/code-copy-blocked.html`](../../../fixtures/site/at/code-copy-blocked.html)
- Correct pattern: [`fixtures/site/at/code-copy-blocked-ok.html`](../../../fixtures/site/at/code-copy-blocked-ok.html)

See also [CAPTCHA and sign-in](captcha.md#sign-in-without-a-captcha).
