## Requested core/browser changes

- **None required.** The engine works against the current `@clear-a11y/browser` and `@clear-a11y/core` contracts.
- Optional, for the coordinator: if S04 (visual) also decodes screenshots, move `decodePng` and the pixel helpers (`contrastRatio`, `diffStats`, `focusChange`) into `@clear-a11y/browser` (or a small shared util) so both engines use one implementation.
- Optional, tooling: give the workspace-plugin rule generator a flag such as `--existing-fixture` that skips writing the barrier page when it already exists.
