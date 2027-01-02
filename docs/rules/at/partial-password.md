---
id: at/partial-password
title: Password asked for one character at a time
engine: engine-at
wcag: [3.3.8]
tier: likely
---

# Password asked for one character at a time

**Rule:** `at/partial-password` · **WCAG:** 3.3.8 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A sign-in step that asks for some characters of a password or memorable word ("Enter characters 2, 5 and 8 of your password"), each in its own one-character box (`maxlength="1"`). engine-at groups one-character boxes that share a fieldset, a group, a form or a parent, and reads the legend, labels and instructions around them. The group is reported when the text names a password, passcode or memorable word and asks for characters, letters or digits of it, or when every box is masked (`type="password"`) and nothing says it is a code that was sent. Boxes for a code that was sent are checked by [`at/split-code-paste`](split-code-paste.md) instead.

## Who it affects

- Password managers and paste can't fill single characters, so people must remember the whole secret and count through it to find each character.
- That is a cognitive function test (recall plus counting), which 3.3.8 does not allow without another method or a mechanism that helps. People with memory, dyslexia, dyscalculia or other cognitive disabilities are slowed down or locked out.

## Tier

`likely`. The page may offer another way to sign in (a passkey, a code sent by text message) that this check can't see. See [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## How to fix

Ask for the whole password in one field that password managers can fill. If you need a second step, send a one-time code or offer a passkey:

```html
<label for="password">Password</label>
<input id="password" type="password" autocomplete="current-password" />
```

## Examples

- Barrier: [`fixtures/site/at/partial-password.html`](../../../fixtures/site/at/partial-password.html)
- Correct pattern: [`fixtures/site/at/partial-password-ok.html`](../../../fixtures/site/at/partial-password-ok.html)

See also [CAPTCHA and sign-in](captcha.md#sign-in-without-a-captcha).
