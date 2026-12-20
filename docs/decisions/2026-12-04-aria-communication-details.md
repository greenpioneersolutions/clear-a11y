## 2026-12-04: ARIA communication details

- **Decision:** Status-message findings (4.1.3) are capped at `needs-review` per member (`SetMember.maxTier`). 4.1.3 requires status messages to be exposed; whether one says enough is a judgment the criterion only arguably covers, so a person decides (CLAUDE.md: ambiguous mapping means `needs-review`).
- **Decision:** The judge leaves cases to the judges that already cover them: labels that partly overlap or replace a symbol go to `ai/label-in-name`, errors tied to `aria-invalid` fields to `ai/error-clarity`. Landmark, region, dialog, group and progress bar names are not compared with their content.
- **Decision:** Set members can carry their own `wcag` and `maxTier`, so one set judge can report under different criteria per element.
- **Why:** One review per item, under the criterion that fits, without asking a model the same question twice.
