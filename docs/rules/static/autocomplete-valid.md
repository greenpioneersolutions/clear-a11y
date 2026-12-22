---
axe: autocomplete-valid
title: Autocomplete value that browsers don't recognize
wcag: [1.3.5]
---

# Autocomplete value that browsers don't recognize

**Rule:** `static/autocomplete-valid` · **WCAG:** 1.3.5 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `autocomplete-valid`)

## What it catches

A form field whose `autocomplete` attribute is not a value the HTML standard defines, so browsers ignore it. The field's purpose (email, phone, postcode and so on) is then not identified in code, which is what 1.3.5 Identify Input Purpose asks for.

A valid value is a list of words in a fixed order: an optional `section-<name>`, an optional `shipping` or `billing`, an optional `home`, `work`, `mobile`, `fax` or `pager` (only before phone, email and chat fields), then exactly one field name such as `email`, `tel`, `postal-code` or `given-name`, and optionally `webauthn` at the end. `on` and `off` are valid too. The usual mistakes:

- a made-up or misspelled field name: `e-mail`, `postcode`, `phone`, `zip`, `firstname`;
- words in the wrong order: `tel mobile` instead of `mobile tel`, or `work shipping email`;
- two field names, or a comma between words: `address-line1 address-line2`, `work,email`;
- a section or contact word with no field name after it: `shipping`, `work`;
- a contact word before a field that can't have one: `work photo`.

axe checks only that the value is valid. It can't tell that a field with no `autocomplete` at all asks for personal data, or that a valid token names the wrong purpose (`autocomplete="email"` on a phone field). Clear A11Y's own rules cover those: [`at/autocomplete-missing`](../at/autocomplete-missing.md), [`at/autocomplete-wrong-purpose`](../at/autocomplete-wrong-purpose.md) and [`at/autocomplete-conflict`](../at/autocomplete-conflict.md). When the value doesn't end in a field name, they leave the field to this rule, so it is reported once.

## Who it affects

People with memory, language or cognitive disabilities, and people for whom typing is slow or painful, rely on the browser and password manager to fill in their details. An invalid value turns that off for the field, so they type everything by hand, on every site. Tools that add familiar icons to fields (an envelope for email, a phone for phone numbers) also read the token, and show nothing.

## How to fix

Use the exact field name from the HTML autofill list, with any extra words before it in the standard order.

```html
<!-- Before: browsers don't recognize these values -->
<input id="email" type="email" autocomplete="e-mail" />
<input id="phone" type="tel" autocomplete="tel mobile" />
<input id="postcode" autocomplete="postcode" />

<!-- After -->
<input id="email" type="email" autocomplete="email" />
<input id="phone" type="tel" autocomplete="mobile tel" />
<input id="postcode" autocomplete="postal-code" />
```

If a field doesn't ask for the user's own data, leave `autocomplete` off or set it to `off`; don't invent a value.

**React:** the attribute is written `autoComplete`, with the same values (`<input autoComplete="postal-code" />`). **Vue:** the same as HTML.

## Correct pattern

A contact form: each field has a valid token that names what it asks for, and the phone field puts the contact word `mobile` before the field name.

```html
<form action="/contact" method="post">
  <p>
    <label for="email">Email address</label>
    <input id="email" name="email" type="email" autocomplete="email" />
  </p>
  <p>
    <label for="phone">Mobile phone number</label>
    <input id="phone" name="phone" type="tel" autocomplete="mobile tel" />
  </p>
  <p>
    <label for="postcode">Postcode</label>
    <input id="postcode" name="postcode" autocomplete="postal-code" />
  </p>
  <p><button type="submit">Save details</button></p>
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/contact --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/autocomplete-valid` no longer fires on that field. Then fill the form in a browser that has your details saved: the browser should offer to fill each field.

## Examples

- Barrier: [`fixtures/site/static/autocomplete-invalid.html`](../../../fixtures/site/static/autocomplete-invalid.html) (`e-mail`, `tel mobile` and `postcode`)
- Correct pattern: [`fixtures/site/static/autocomplete-valid-ok.html`](../../../fixtures/site/static/autocomplete-valid-ok.html) (the code above)

## Further reading

- [axe-core rule `autocomplete-valid` on Deque University](https://dequeuniversity.com/rules/axe/4.14/autocomplete-valid)
- [Understanding SC 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) (W3C)
- [Technique H98: Using HTML autocomplete attributes](https://www.w3.org/WAI/WCAG22/Techniques/html/H98) (W3C)
- [Autofill field names in the HTML standard](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill) (WHATWG)
- Related pages: [`label`](label.md) (form field without a label)
