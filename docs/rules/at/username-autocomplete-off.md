---
id: at/username-autocomplete-off
title: Sign-in username field turns off autocomplete
engine: engine-at
wcag: [3.3.8]
tier: needs-review
---

# Sign-in username field turns off autocomplete

**Rule:** `at/username-autocomplete-off` · **WCAG:** 3.3.8 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

The username or email field of a sign-in form with `autocomplete="off"`, on the field itself or on its form when the field has no token of its own. The field must come before the form's password field, and its type (`email`), label or name must say it identifies the account (username, email, login, account or customer number, phone).

The password field with `autocomplete="off"` is [`at/auth-paste-blocked`](auth-paste-blocked.md). The same "off" is also asked about under 1.3.5 by [`at/autocomplete-missing`](autocomplete-missing.md).

## Who it affects

- Password managers use the username field to find the right saved sign-in ([technique H100](https://www.w3.org/WAI/WCAG22/Techniques/html/H100)). When it tells them not to fill, some skip the password too, so people must remember and type both.
- People with memory, dyslexia or motor disabilities rely on that filling.

## Tier

`needs-review`. Browsers often ignore `autocomplete="off"` on sign-in forms, so a person checks whether filling still works. See [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## How to fix

```html
<label for="username">Username</label>
<input id="username" name="username" type="text" autocomplete="username" required />
```

## Examples

- Barrier: [`fixtures/site/at/username-autocomplete-off.html`](../../../fixtures/site/at/username-autocomplete-off.html)
- Correct pattern: [`fixtures/site/at/username-autocomplete-off-ok.html`](../../../fixtures/site/at/username-autocomplete-off-ok.html)

See also [CAPTCHA and sign-in](captcha.md#sign-in-without-a-captcha).
