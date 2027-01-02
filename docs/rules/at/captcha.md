---
title: CAPTCHA and sign-in
engine: engine-at
wcag: [1.1.1, 3.3.8]
---

# CAPTCHA and sign-in

Screen reader users rank CAPTCHA as the most problematic thing on the web ([WebAIM Screen Reader User Survey #10](https://webaim.org/projects/screenreadersurvey10/)). This page explains what Clear A11Y checks, what it never does, and how to scan sign-in flows that have a CAPTCHA.

## What Clear A11Y checks

engine-at finds CAPTCHAs on the page you scan, from its own markup:

- **CAPTCHA services** (reCAPTCHA, hCaptcha, Cloudflare Turnstile, Friendly Captcha, AWS WAF CAPTCHA, GeeTest, Arkose Labs): by script and frame address, container class, hidden response field and `data-sitekey`. One question per provider per page, citing the provider's accessibility documentation: [`at/captcha-provider`](captcha-provider.md).
- **Home-grown CAPTCHAs**: an image whose id, class or name says "captcha" next to a text field, a field that asks for "the characters shown", an image-selection check, or a sum question.
  - The image's text alternative must say what it is for: [`at/captcha-purpose-missing`](captcha-purpose-missing.md) (`likely`).
  - Its alt text must not be the answer: [`at/captcha-alt-answer`](captcha-alt-answer.md) (`needs-review`).
  - It needs an audio version or another way past it: [`at/captcha-no-alternative`](captcha-no-alternative.md) (`likely`).
- **Sign-in**: a transcription, sum or question CAPTCHA in a sign-in form is a cognitive function test under 3.3.8: [`at/captcha-sign-in`](captcha-sign-in.md) (`likely`, or `needs-review` when the page offers a passkey, an emailed link or another account). Image selection is object recognition, which 3.3.8 allows.

No CAPTCHA finding is ever a `violation`. A missing `alt` on a CAPTCHA image is still [`static/image-alt`](../static/image-alt.md), and a provider frame with no title is still [`static/frame-title`](../static/frame-title.md).

The word "captcha" in ordinary text, or in a product photo's file name, is not a CAPTCHA and is never reported.

## Sign-in without a CAPTCHA

A sign-in step can be a cognitive function test with no CAPTCHA at all: remembering a password, counting through it, or transcribing a code. WCAG 3.3.8 allows it only with another method or a mechanism that helps, and the most common mechanisms are password managers and paste. These checks find the steps that shut them out. None of them is ever a `violation`.

| Rule                                                             | What it finds                                                                                               | Tier           |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------- |
| [`at/auth-paste-blocked`](auth-paste-blocked.md)                 | A password or one-time-code field cancels paste, or the login password has `autocomplete="off"`             | `likely`       |
| [`at/partial-password`](partial-password.md)                     | "Characters 2, 5 and 8 of your password" in one-character boxes                                             | `likely`       |
| [`at/split-code-paste`](split-code-paste.md)                     | A code split into boxes, with no `autocomplete="one-time-code"`, that a pasted code doesn't fill (F109)     | `likely`       |
| [`at/password-field-nonstandard`](password-field-nonstandard.md) | A password field that isn't `type="password"`, or is read-only behind an on-screen keypad                   | `needs-review` |
| [`at/username-autocomplete-off`](username-autocomplete-off.md)   | `autocomplete="off"` on the username of a sign-in form (H100)                                               | `needs-review` |
| [`at/code-copy-blocked`](code-copy-blocked.md)                   | A sign-in code shown on screen that can't be selected or copied                                             | `needs-review` |
| [`repo/auth-paste/paste-blocked`](../repo/auth-paste.md)         | `onPaste={(e) => e.preventDefault()}` and similar on password and code fields in source, with file and line | `likely`       |

Two of them dispatch events, on a fresh load and never in or near a CAPTCHA:

- **Split code boxes:** engine-at pastes a made-up code into the first box with a synthetic, cancelable `paste` event, the same way `at/auth-paste-blocked` tests paste, then counts the boxes that filled. While it does, the page's forms can't submit and requests other than GET are refused, so a page that sends the code when the last box fills sends nothing. The page is loaded again afterwards.
- **Shown codes:** a cancelable `copy` event is dispatched on a code next to sign-in words ("verification code", "backup codes", "setup key"), and `user-select` is read around it.

The other checks only read the page, so they also run on the steps of a [recorded flow](../../flows.md), which is how most second steps (a code, a recovery page) are reached.

## What Clear A11Y never does

Clear A11Y never tries to solve, get past or farm out a CAPTCHA.

- **It never clicks a CAPTCHA checkbox, opens its challenge, types an answer or submits a form that has one.** The state explorer and engine-at's probes stay off every control in a CAPTCHA and in any form that holds one, and off forms whose field asks a sum.
- **It never sends a CAPTCHA image to an AI model.** The AI alt-text judges leave CAPTCHA images out, as a screenshot and as text: a model asked to describe a text CAPTCHA would be solving it.
- **It never looks inside a provider's frame.** The site's own scripts can't read a cross-origin frame, the site owner can't change the provider's markup, and probing it would be interacting with a third party's service. Findings point only at what the site owner controls: which provider and settings, the purpose text, and an alternative route.

## Scanning sign-in flows in CI

Don't ask Clear A11Y to get past a live CAPTCHA. Instead:

- Scan a staging site that uses the provider's documented test keys, which always pass without a challenge: [reCAPTCHA](https://developers.google.com/recaptcha/docs/faq), [hCaptcha](https://docs.hcaptcha.com/) and [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) publish them.
- Or record the flow after the CAPTCHA step with [recorded flows](../../flows.md), on an environment where the check is switched off for test accounts.

The pages before and after the check are scanned as usual, and the CAPTCHA on the sign-in page still gets its question.

## Inventory

Each CAPTCHA finding carries the CAPTCHA as structured data in `evidence.data.captcha`: source (provider or home-grown), provider and its accessibility documentation, mode (visible, invisible or unknown), challenge, form, whether it is part of signing in, the purpose text found, the alternatives found (or "none found") and the other sign-in methods found. `readCaptchaInventory` in `@clear-a11y/engine-at` returns the same list for every CAPTCHA on a page, including ones with no finding.
