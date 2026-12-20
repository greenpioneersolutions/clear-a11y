## Requested core/browser changes

None required. Nice to have later:

- `@clear-a11y/browser`: a shared `pressAndObserve(page, selector)` helper. engine-at and engine-widgets each have a small press-and-settle driver, kept separate because engines must not import each other.
- Runner: optional cross-state dedupe for findings whose rule declares itself state-independent (see the "probes buttons and forms itself" decision).
