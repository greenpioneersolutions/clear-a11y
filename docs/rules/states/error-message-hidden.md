---
id: states/error-message-hidden
title: Error message is hidden from screen readers
engine: engine-states
wcag: [3.3.1]
tier: likely
---

# Error message is hidden from screen readers

**Rule:** `states/error-message-hidden` · **WCAG:** 3.3.1 · **Tier:** `likely` · **Engine:** `engine-states`

## What it catches

A form shows an error message on screen, but the message, or a box around it, has `aria-hidden="true"`. Sighted people read "Membership number is invalid. Enter the 8 digits on your card."; a screen reader skips it.

The states engine reads the page as it loads (for example, a form the server sent back with its errors). It reports a box when all of these are true:

- the box is the outermost element with `aria-hidden="true"`, it is visible, it holds text and no form field, and it sits in a visible form or just before one (the form is one of the next four elements beside it);
- the box, a box inside it, or a box around it (up to the form) is marked as an error message: `role="alert"`, `aria-live="assertive"`, or an id or class with "error", "invalid", "validation" or "problem" in it;
- its text reads as an error: it has a word such as "error", "invalid", "wrong", "required", "must" or "fill", and is at most 300 characters;
- no element points at the box or at an element inside it with `aria-describedby`, `aria-errormessage`, `aria-labelledby` or `aria-details`. Text reached that way is read even under `aria-hidden`, so a field linked to its message is fine;
- the same text isn't exposed anywhere else on the page: not in text outside every `aria-hidden` subtree (a visually hidden copy, a live region that still holds it), and not in an `aria-label` or `aria-description`. Case and punctuation are ignored when comparing.

The tier is `likely`, not `violation`: a page can tell screen reader users about the error in other words (a live region that announced a shorter sentence and was then cleared), and this check only compares the text that is on the page now.

**Not checked on purpose: a message hidden with `display: none`.** ACT rule 36b590 fails its third example, an error message with `display: none` that the submit button points at. This rule leaves that case out: real forms keep hidden message templates in the page all the time (one per field, shown only when that field is wrong), so a hidden message is usually not an error people are meant to see yet. Telling a forgotten message from a template needs to know that an error happened, which is what the after-submit rules do: [`states/error-not-in-text`](error-not-in-text.md) reports a field that is marked wrong with no text at all.

The message words are English only. Messages in other languages are not read, so the rule can miss a barrier there but doesn't invent one.

WCAG references: [Understanding SC 3.3.1 Error Identification](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) asks that the item in error is identified and the error is described to the user in text, and text is only described to a screen reader user if it is in the accessibility tree. ACT rule [36b590 "Error message describes invalid form field value"](https://www.w3.org/WAI/standards-guidelines/act/rules/36b590/proposed/) fails its fourth example for this reason: the message is visible but not included in the accessibility tree. Techniques: [ARIA19](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA19) (`role="alert"` or live regions to identify errors) and [ARIA21](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA21) (`aria-invalid` to indicate an error field).

## Who it affects

- Screen reader users, who never hear the message. They may not know the form was sent back, or which answer to fix.
- Braille display users, for the same reason.
- Voice control users who rely on the accessibility tree to find what is on screen.

## How to fix

Remove `aria-hidden="true"` from the error message. Link the message to its field and mark the field:

```html
<label for="member-number">Membership number</label>
<input id="member-number" aria-invalid="true" aria-describedby="member-error" />
<p id="member-error">Membership number is invalid. Enter the 8 digits on your card.</p>
```

If the message was hidden to stop a screen reader from reading it twice (once from a live region, once on the page), hide the duplicate instead: keep the message people see in the accessibility tree.

## Evidence

The finding's target is the hidden box. Its state is `default` (the page as it loads). `evidence.data` has the message text (`errorText`), the form (`form`) and `ariaHidden: true`. The screenshot is the box as people see it.

## Examples

- Barrier: [`fixtures/site/states/error-message-unclear.html`](../../../fixtures/site/states/error-message-unclear.html) (the "Membership card" form)
- Correct pattern: [`fixtures/site/states/error-message-unclear-ok.html`](../../../fixtures/site/states/error-message-unclear-ok.html) (messages in the accessibility tree, linked to their fields)
- External: ACT rule 36b590 Failed Example 4.
