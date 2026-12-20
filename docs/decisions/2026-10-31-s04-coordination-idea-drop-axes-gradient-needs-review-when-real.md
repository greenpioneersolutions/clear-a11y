## Coordination idea: drop axe's gradient needs-review when real pixels pass (not implemented)

- **Idea:** axe reports `static/color-contrast` as `needs-review` for text on gradients and images (the remaining benchmark noise: `visual/ok.html` `h2`). The visual engine measures exactly those elements. When it measured a selector and the text passes, the runner could drop axe's `needs-review` for the same selector, page and state as a small pure post-processing step in `packages/runner`.
- **Why not now:** The engine contract returns only `Finding[]`, so passing measurements have nowhere to go. Encoding passes as findings would be wrong, and a side channel on the engine object would be a hidden contract. It needs the small contract change requested below.
