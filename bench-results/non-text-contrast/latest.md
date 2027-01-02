# Non-text contrast (WCAG 1.4.11)

Generated 2027-01-02T02:47:44.997Z · 29 pages (15 correct-pattern) · 19 expected issues on 1.4.11.

Every tool scans the same fixture pages, served on 127.0.0.1 with no network. Only findings that cite 1.4.11 count: they match an expected issue as in the seeded benchmark, and any other finding of theirs counts against precision (on a correct-pattern page, as noise). `likely` and `needs-review` precision are lower bounds and reporting only.

## Results by tool

| Tool | Recall | `violation` precision | `likely` precision | `needs-review` precision | Correct-pattern pages with findings |
|---|---|---|---|---|---|
| Clear A11Y | 100.0% (19/19) | n/a (0/0) | 100.0% (18/18) | 100.0% (3/3) | 0/15 |
| axe-core | 0.0% (0/19) | n/a (0/0) | n/a (0/0) | n/a (0/0) | 0/15 |
| IBM Equal Access | skipped | | | | |

**How each tool ran**

- **Clear A11Y**: Every default engine with page states, no AI, as in the seeded benchmark.
- **axe-core**: The axe-core layer alone (engine-static, the `--engines=static` axe-only baseline), default page state. Its few checks of our own cite no criterion the suite scores.
- **IBM Equal Access**: `accessibility-checker-engine` with its `IBM_Accessibility` policy, default page state; its criteria are IBM’s own rule-to-checkpoint mapping. Opt-in: the engine is not a dependency of the repo. Skipped: accessibility-checker-engine is not installed. It is not a dependency of the repo: install it (`pnpm add -w -D accessibility-checker-engine`, without committing the change) or pass `--ibm-engine=<path to ace.js>` to add the IBM Equal Access row.

## Recall by pattern

| Pattern | Pages | Clear A11Y | axe-core | IBM Equal Access |
|---|---|---|---|---|
| control: Boundaries of controls: text fields, custom checkboxes, radios, switches, sliders and symbols that are a control's only visible content | 22 | 11/11 · noise 0/12 | 0/11 · noise 0/12 | skipped |
| state: The change that shows a control's state, such as checked and unchecked | 2 | 1/1 · noise 0/1 | 0/1 · noise 0/1 | skipped |
| focus: Focus indicators drawn by the author | 3 | 4/4 · noise 0/1 | 0/4 · noise 0/1 | skipped |
| graphic: Graphics needed to understand the content: status icons and charts | 2 | 3/3 · noise 0/1 | 0/3 · noise 0/1 | skipped |

Each cell: matched / expected issues, then correct-pattern pages with findings / correct-pattern pages.

## Results by issue

| Issue | Pattern | Clear A11Y | axe-core | IBM Equal Access |
|---|---|---|---|---|
| `visual/non-text-contrast#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-dialog#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-focused#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-ring#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-shadow#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-checkbox#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-radio#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-switch#1` | control | found (`visual/non-text-contrast`) | missed | skipped |
| `visual/non-text-contrast-slider#1` | control | found (`visual/non-text-contrast`, `visual/state-change-contrast`) | missed | skipped |
| `visual/symbol-contrast#1` | control | found (`visual/symbol-contrast`) | missed | skipped |
| `visual/symbol-contrast#2` | control | found (`visual/symbol-contrast`) | missed | skipped |
| `visual/state-change-contrast#1` | state | found (`visual/state-change-contrast`) | missed | skipped |
| `keyboard/focus-low-contrast#1` | focus | found (`keyboard/focus-indicator-contrast`) | missed | skipped |
| `keyboard/focus-ring-contrast#1` | focus | found (`keyboard/focus-indicator-contrast`) | missed | skipped |
| `keyboard/focus-ring-contrast#2` | focus | found (`keyboard/focus-indicator-contrast`) | missed | skipped |
| `keyboard/focus-ring-contrast#3` | focus | found (`keyboard/focus-indicator-contrast`) | missed | skipped |
| `visual/graphic-contrast#1` | graphic | found (`visual/graphic-contrast`) | missed | skipped |
| `visual/graphic-contrast#2` | graphic | found (`visual/graphic-contrast`) | missed | skipped |
| `visual/graphic-contrast#3` | graphic | found (`visual/graphic-contrast`) | missed | skipped |
