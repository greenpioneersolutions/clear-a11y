## 2026-11-01: autocomplete-missing skips custom comboboxes

- **Decision:** `at/autocomplete-missing` ignores fields with `role="combobox"` or `aria-autocomplete`, along with fields in a search landmark and fields about someone else (recipient, friend, gift, colleague).
- **Why:** The scan of every fixture flagged `widgets/combobox-keyboard-ok.html` (a "Country" combobox). Custom comboboxes turn browser autofill off on purpose so it doesn't cover their own listbox; a token there is allowed but not what auditors expect. The other new hits on existing fixtures were real 1.3.5 issues on pages meant to have a single barrier, so those pages got the token instead: `static/form-missing-label.html` (`autocomplete="email"`) and the Storybook modal stories (`newsletter-email`, inline attribute, no line numbers moved).
- **Alternatives:** Adding `autocomplete="country-name"` to the widget fixture (owned by another area, and it would teach a pattern that breaks real comboboxes).
