---
id: at/captcha-sign-in
title: Sign-in asks to solve a CAPTCHA or puzzle
engine: engine-at
wcag: [3.3.8]
tier: likely
---

# Sign-in asks to solve a CAPTCHA or puzzle

**Rule:** `at/captcha-sign-in` · **WCAG:** 3.3.8 · **Tier:** `likely`, or `needs-review` when the page offers another way to sign in · **Engine:** `engine-at`

## What it catches

A sign-in form that asks people to transcribe characters from an image, solve a sum ("What is 3 + 4?") or answer a question in a field marked as a CAPTCHA. 3.3.8 Accessible Authentication (Minimum) doesn't allow a cognitive function test at any step of signing in, unless there is another method without one, a mechanism that helps, or the test is recognizing objects or content the user provided.

A form counts as sign-in when it has a password field that isn't a new password, or a one-time-code field, or it is named for signing in (its label, heading, id, action or submit text says sign in or log in) and not for signing up.

engine-at then looks at the page's buttons and links for other ways to sign in and lists them in the evidence:

- **passkey**: "Sign in with a passkey", "Use a security key", Face ID, Touch ID, Windows Hello;
- **email-link**: "Email me a sign-in link", "magic link";
- **account: Name**: "Sign in with Google", "Continue with Apple".

Not reported:

- **Image selection** ("Select all images with a bicycle"). That is object recognition, which 3.3.8 allows. It still gets the 1.1.1 checks ([`at/captcha-purpose-missing`](captcha-purpose-missing.md), [`at/captcha-no-alternative`](captcha-no-alternative.md)).
- **A CAPTCHA service widget.** We don't open its challenge, so we can't tell what it asks. [`at/captcha-provider`](captcha-provider.md) asks about it, with 3.3.8, when it sits in a sign-in form.
- **CAPTCHAs outside sign-in** (a contact form on the same page).

## Who it affects

People with dyslexia, dyscalculia, memory or cognitive disabilities can fail a transcription or sum and be locked out of their own account. Blind users faced with an image CAPTCHA are locked out unless there is an alternative.

## Tier

`likely` when the page offers no other way to sign in. `needs-review` when it does: a person checks that the other way really avoids the test. The question names the methods found. See [Understanding 3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## Evidence

`evidence.data.captcha`: `challenge` (`text`, `sum` or `question`), `form`, `signIn: true`, `signInMethods` (the methods found, or `none found`), `purposeText` and, for an image, `alternatives`.

## How to fix

Take the puzzle out of sign-in. Rate limits, risk checks and a provider's invisible mode with an accessible fallback protect the form without a test. If you keep a check, offer a way to sign in without it:

```html
<form action="/sign-in" method="post">
  <label for="email">Email address</label>
  <input id="email" type="email" autocomplete="username" />
  <label for="password">Password</label>
  <input id="password" type="password" autocomplete="current-password" />
  <button type="submit">Sign in</button>
</form>
<button type="button" id="passkey">Sign in with a passkey</button>
<p>Or <a href="/sign-in/email-link">email me a sign-in link</a>.</p>
```

## Examples

- Barrier: [`fixtures/site/at/captcha-sign-in.html`](../../../fixtures/site/at/captcha-sign-in.html), [`fixtures/site/at/captcha-sign-in-sum.html`](../../../fixtures/site/at/captcha-sign-in-sum.html)
- Question (needs-review): [`fixtures/site/at/captcha-sign-in-alternative.html`](../../../fixtures/site/at/captcha-sign-in-alternative.html)
- Correct pattern: [`fixtures/site/at/captcha-sign-in-ok.html`](../../../fixtures/site/at/captcha-sign-in-ok.html), [`fixtures/site/at/captcha-image-selection-ok.html`](../../../fixtures/site/at/captcha-image-selection-ok.html)
