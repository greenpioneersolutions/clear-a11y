## 2026-12-04: Review shortcuts are Alt+Shift chords, single letters only inside the panel

- **Decision:** Alt+Shift+A/D/S (agree, disagree, skip) work anywhere; plain A/D/S only while focus is in the overlay panel and not in a text field.
- **Why:** WCAG 2.1.4 allows single-character shortcuts only when the component has focus, and the tester is often testing the page itself with the keyboard. Matches the desktop app's Alt+Shift answer keys and uses `KeyboardEvent.code` so keyboard layouts agree.
- **Alternatives:** Single letters everywhere (clash with typing in the page under test).
- **Update:** The key letters are no longer drawn inside the Agree, Disagree and Skip buttons. With them, the visible label ("Agree A") didn't match the accessible name ("Agree"), so voice control users couldn't say what they saw (2.5.3, found by `engine-voice` in the overlay dogfood). A visible line under the buttons lists the keys, and `aria-keyshortcuts` exposes them.
