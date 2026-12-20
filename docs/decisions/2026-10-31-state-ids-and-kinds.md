<!-- From slice S03 (states) -->

## 2026-10-31: State ids and kinds

- **Decision:** Ids are `<kind>:open#<target>` for widgets (`dialog:open#settings-dialog`, `menu:open#site-menu`) and `form-empty#<form>` / `form-invalid#<form>` for forms. Kinds: `menu`, `dialog`, `accordion`, `tab`, `tooltip`, `disclosure`, `popover`, `form-empty`, `form-invalid`. The target is the revealed content's id, else the trigger's id or name, sanitized; collisions get `-2`, `-3`.
- **Why:** Matches the ids used in the S03 task brief and the `StateMeta.kind` examples in `@clear-a11y/browser` (`dialog`, not the slice text's `modal`). Expected issues can match by prefix (`"state": "menu:open"`).
- **Alternatives:** `form:invalid#signup` (slice text); rejected to keep the kind visible as a single token.
