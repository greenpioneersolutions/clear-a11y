## 2026-11-01: Desktop scan pickers keep focus (found by the new 3.2.2 rule)

- **Decision:** The desktop renderer moves focus to the view heading (and announces the view) only when the view changes, no longer when only the scan changes. Choosing another scan in the Focus path and Review pickers now keeps focus on the picker.
- **Why:** The desktop dogfood scan failed with two `states/context-change-on-input` findings: changing the "Scan" select moved focus to `#view-heading`. That is a real 3.2.2 problem (keyboard users arrowing through the select were thrown to the heading after the first change), and our UI must pass Clear A11Y with zero findings.
- **Alternatives:** Excluding focus moves to headings from the rule (would hide the same problem on other sites).
