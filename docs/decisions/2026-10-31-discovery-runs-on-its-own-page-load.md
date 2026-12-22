## 2026-10-31: Discovery runs on its own page load

- **Decision:** The runner runs discovery on a separate page and closes it, instead of reusing and reloading the default-state page.
- **Why:** The mouse position survives a reload, so the last hover-tooltip stayed open in the "default" state and was reported there (found by the first benchmark run on `states/tooltip-contrast.html`). A separate page also keeps the route guard off the default state.
- **Alternatives:** Reset the mouse and blur after discovery; fragile against other leftovers (focus, storage, guard).
