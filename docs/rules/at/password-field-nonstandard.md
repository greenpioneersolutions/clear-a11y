---
id: at/password-field-nonstandard
title: Password field that a password manager may not fill
engine: engine-at
wcag: [3.3.8]
tier: needs-review
---

# Password field that a password manager may not fill

**Rule:** `at/password-field-nonstandard` · **WCAG:** 3.3.8 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A field that asks for a password, passcode or PIN (by its label, `autocomplete` token or name) but isn't a normal password field:

- it is a text field (`type="text"`, `tel`, `number` or no type, often masked with CSS such as `-webkit-text-security`) in a sign-in form or next to an on-screen keypad; or
- it is `readonly` (or keeps the keyboard away with `inputmode="none"`) and filled from an on-screen keypad (buttons for each digit 0 to 9), or read-only in a sign-in form.

Left alone: fields about the password ("Password hint", "Forgot password"), codes that were sent ("One-time passcode", `autocomplete="one-time-code"`), single boxes of a partial-password prompt ([`at/partial-password`](partial-password.md)), and a text field in a form with a show or hide password button (the user may have chosen to show it).

## Who it affects

- Password managers look for an editable `type="password"` field. If they don't fill it, people must remember the secret and enter it themselves, a cognitive function test under 3.3.8.
- A read-only field behind a keypad also blocks paste, so people can't copy the secret from their own notes. People with memory, dyslexia or motor disabilities are slowed down or locked out.

## Tier

`needs-review`. Some password managers fill text fields anyway, and a keypad may sit next to a field that also takes typing. The question asks whether a password manager or paste still works. See [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## How to fix

Use a real, editable password field. A keypad can be an extra way to type into it, never the only one:

```html
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required />
```

## Examples

- Barrier: [`fixtures/site/at/password-field-nonstandard.html`](../../../fixtures/site/at/password-field-nonstandard.html) (a read-only text field masked with CSS, filled from a keypad)
- Correct pattern: [`fixtures/site/at/password-field-nonstandard-ok.html`](../../../fixtures/site/at/password-field-nonstandard-ok.html)

See also [CAPTCHA and sign-in](captcha.md#sign-in-without-a-captcha).
