---
id: at/captcha-provider
title: 'CAPTCHA service widget: check its alternatives'
engine: engine-at
wcag: [1.1.1, 3.3.8]
tier: needs-review
---

# CAPTCHA service widget: check its alternatives

**Rule:** `at/captcha-provider` · **WCAG:** 1.1.1 (and 3.3.8 at sign-in) · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A page that embeds a CAPTCHA service: reCAPTCHA, hCaptcha, Cloudflare Turnstile, Friendly Captcha, AWS WAF CAPTCHA, GeeTest or Arkose Labs. engine-at recognizes them from the host page's markup only: the provider's script or frame address, its container class (`g-recaptcha`, `h-captcha`, `cf-turnstile`, `frc-captcha`, `geetest_…`), its hidden response field, or any element with `data-sitekey`. The signatures, each with a link to the provider documentation it came from, are in [`packages/core/src/captcha.ts`](../../../packages/core/src/captcha.ts).

Whether people can complete the widget depends on how the site set it up, and we never open the challenge or look inside the provider's frame (see [CAPTCHA and sign-in](captcha.md)). So engine-at asks one question per provider per page and cites the provider's own accessibility documentation:

> This page uses reCAPTCHA. We don't open the challenge or look inside the provider's frame. reCAPTCHA's accessibility documentation: https://support.google.com/recaptcha/answer/6175971. Is this CAPTCHA set up with an audio or other non-visual option, and can a keyboard and screen reader user complete it?

For an invisible (score-based) widget, which shows no challenge unless the check fails, the question asks what happens when it fails. engine-at reads invisible mode from `data-size="invisible"`, the provider class on a button, reCAPTCHA v3's `api.js?render=<key>` and its badge, and Turnstile's `data-appearance="interaction-only"`. When the widget sits in a sign-in form, or an invisible one runs on a page with a sign-in form, the finding also cites 3.3.8 and asks whether there is a way to sign in without it.

The same widget on many pages has the same target, so its findings share one instance key and a reviewer answers once.

## Who it affects

Blind users when the challenge has no audio option, deafblind users when the only alternative is audio, keyboard users when the widget traps or skips focus, and people with cognitive disabilities when the challenge is a puzzle.

## Tier

`needs-review`, always. Presence is not failure: a provider widget can be set up with alternatives. See [Understanding 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) and [Understanding 3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html).

## Evidence

`evidence.data.captcha`: `provider`, `providerName`, `accessibilityDoc`, `mode` (`visible`, `invisible` or `unknown`), `signals` (`script`, `frame`, `class`, `field`, `sitekey`), `signIn`, and for sign-in the other sign-in methods found (`signInMethods`, or `none found`).

## How to fix

Follow the provider's accessibility documentation: turn on its audio challenge or accessibility option, keep the widget reachable by keyboard, and give people another way to finish when the check fails (contact details, a support route). At sign-in, offer a way to sign in that needs no challenge, such as a passkey or an emailed link.

## Examples

- Barrier: [`fixtures/site/at/captcha-provider.html`](../../../fixtures/site/at/captcha-provider.html)
- Correct pattern: [`fixtures/site/at/captcha-sign-in-ok.html`](../../../fixtures/site/at/captcha-sign-in-ok.html) (sign-in with a passkey and an email link, and no CAPTCHA), [`fixtures/site/at/captcha-word-ok.html`](../../../fixtures/site/at/captcha-word-ok.html) (the word "captcha" in ordinary text, with no widget). Every provider widget gets the question, so these pages show the rule staying silent where no widget is embedded.
