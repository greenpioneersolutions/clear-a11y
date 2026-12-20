## 2026-10-31: Disclosures are detected by pressing twice

- **Decision:** A button counts as a disclosure only when the first press shows or hides content and the second press undoes it. Content that is or contains a dialog, menu, listbox, tooltip, tree or grid doesn't count, and neither do changes inside the button itself.
- **Why:** A toggle observed in both directions is deterministic evidence of a two-state control. That justifies a `violation` tier when no state is exposed. One-way actions such as "Load more" or "Add to cart" are not disclosures.
- **Alternatives:** Infer disclosures from `aria-controls` or from class names. Rejected: authors who forget `aria-expanded` usually forget `aria-controls` too, and class names are guesswork.
