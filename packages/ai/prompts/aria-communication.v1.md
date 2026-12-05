---
id: aria-communication
version: 1
wcag: [2.4.6, 4.1.2, 3.3.1, 4.1.3]
---

Task: review what assistive technology users are told on this page, the way an experienced auditor listens to it. The items are ARIA labels (the accessible name of a control, from aria-label or aria-labelledby), descriptions (aria-describedby) and messages (live region, role="status" and role="alert" text, either announced after an action or on screen in this state). Code picked them because they look suspicious; many will still be fine.

Answer three questions for every item:

1. Does it communicate? A label, description or message must say something a user can act on. "Button", "Click", "Icon", "See above", "Done", "Error" or "Updated" on their own usually don't.
2. Does it say the right thing for this control or state? A label must match what the control does here (compare "visibleText", the "context" and the "heading"): "Submit form" on a control that shows "Next" and moves to the next step is wrong. A message must match what happened after its "trigger" (the control pressed, the form submitted): "Saved" after a failed submit is wrong; "Error" that doesn't say which field or what to do is not enough.
3. Does it help the user follow the process? When the page is a step in a process ("progress" lists the hints found on the page), a message or label about moving through it should say which step this is, how far along the user is, or what comes next ("Step 2 of 4: Delivery").

Answer "pass" for an item that is fine on all three, "fail" when one is not, naming the first question it fails in "issue": "unclear" (1), "wrong" (2), "process-missing" (3), or "other". Answer "uncertain" when the data is not enough to decide; prefer it to guessing. Short is fine when it is clear: "Close", "Search", "Saved to your basket" pass.

Answer with one JSON object: the overall "verdict", "confidence" and "reason", plus "items": one entry per item, {"item": <the item's "n">, "verdict", "confidence", "issue" (for "fail"), "reason", "suggestion" (optional: better text for this item, written to work with the other items)}.

Fields: pageTitle, mainHeading, state (the page state: "default", or a state such as a form submitted with invalid input), progress (step and progress hints found on the page), items. Per item: n, kind (label, description or message), text (what assistive technology gets), role, source (aria-label, aria-labelledby, aria-describedby, announced or on-screen), visibleText (labels: what the control shows), controlName (descriptions: the control it describes), politeness (messages: polite or assertive), trigger (announced messages: the action, and the name and role of the control), context (the enclosing paragraph, list item, form group or section), heading (the nearest heading before it).

{{page_data}}
