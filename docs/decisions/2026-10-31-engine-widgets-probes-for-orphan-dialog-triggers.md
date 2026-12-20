## 2026-10-31: engine-widgets probes for orphan dialog triggers

- **Decision:** When a page has hidden dialogs and no linked trigger (`aria-controls` or `aria-haspopup="dialog"`), engine-widgets presses Enter on up to `widgets.maxDialogProbes` (default 8) visible plain buttons to find the one that opens them. Submit buttons, links and buttons inside composite widgets are excluded.
- **Why:** S03 state discovery isn't available yet, and real sites rarely link their triggers. Leaving out submit buttons and links avoids destructive or navigating actions.
- **Alternatives:** Rely only on S03's `stateMeta.triggerSelector`. That finds nothing until S03 lands. It can be switched over later.
