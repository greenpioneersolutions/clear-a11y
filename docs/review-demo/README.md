# Guided review demo

A sample guided review on the seeded-barrier fixture pages in `fixtures/site/keyboard/` (no real site, no real audit data). It was recorded by the review integration test (`packages/review/test/live.integration.test.ts`, run with `REVIEW_SCREENSHOTS=<dir>`). The fixture server's random port was replaced with `4173`, the port `pnpm nx run fixtures:serve` uses.

| File                                                 | What it shows                                                                                                                                |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [overlay-item.png](overlay-item.png)                 | A `needs-review` finding (2.4.1, no skip link): the element outlined on the page and the panel with the message, tier, question and actions. |
| [overlay-focus-path.png](overlay-focus-path.png)     | A keyboard finding (2.4.3): the focus path drawn as numbered stops, with the backward jump dashed in red.                                    |
| [overlay-dialog-state.png](overlay-dialog-state.png) | A finding seen in a hidden state: the dialog was reopened with the scan's state replay before the item was shown.                            |
| [overlay-new-issue.png](overlay-new-issue.png)       | Logging an issue the scan missed: element, WCAG success criterion and note.                                                                  |
| [desktop-review-live.png](desktop-review-live.png)   | The desktop app's Review questions view with the **Review live** card, from the desktop dogfood test.                                        |
| [audit.html](audit.html)                             | The exported audit report: 5 confirmed, 1 rejected, 1 logged by the tester, success criteria covered, tester, dates and review time.         |
| [audit.json](audit.json)                             | The same report as JSON (`format: "clear-a11y-audit"`).                                                                                      |

The review time in this sample comes from a scripted run (about 0.1 s per item), not a person. It shows that time is recorded per item, not how long a human takes.
