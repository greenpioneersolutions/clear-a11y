## 2026-11-01: Rule-generated fixtures live in wcag/, not at/<rule>

- **Decision:** The rule generator's `fixtures/site/at/<rule>.html` and `-ok.html` stubs were removed for the nine new engine-at rules; each rule's barrier and correct pattern are the `wcag/` pages for its criterion, and the rule docs link there.
- **Why:** The same barrier twice (once under `at/`, once under `wcag/`) would count one issue twice in recall and double the scan time for no new information.
- **Alternatives:** Keeping both (duplicated issues); generating the `wcag/` pages from the rule generator (it only knows the `<engine>/<rule>` layout).
