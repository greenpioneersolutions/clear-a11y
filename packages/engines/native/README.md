# @clear-a11y/engine-native

Checks native iOS and Android app screens (accessibility tree, screenshots, font scaling, keyboard) captured through Appium.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly. To scan an app, use `clear-a11y scan app://<appId>` (see [Native app scanning](../../../docs/native.md)).

## Install

```sh
pnpm add @clear-a11y/engine-native
```

## Usage

The engine runs on a `ScreenContext` from `@clear-a11y/device`: a `ScreenCapture` (one screen's accessibility tree, screenshots, larger text sizes, landscape and keyboard walk, captured live through Appium or loaded from a recording) plus the scan state, config, a logger and an artifact sink. Every check is a pure function of the capture, so it gives the same result on a live device and on a recording, and needs no device in tests.

```ts
import { createNativeEngine } from '@clear-a11y/engine-native';
import { loadCaptures, type NativePassInput, type ScreenContext } from '@clear-a11y/device';
import { resolveConfig } from '@clear-a11y/core';

const engine = createNativeEngine();
const passes: NativePassInput[] = [];
for (const capture of await loadCaptures('fixtures/native/recorded', 'android')) {
  const ctx: ScreenContext = {
    capture, // or captureScreen(session, ...) on a live Appium session
    state: 'default',
    config: resolveConfig({}),
    log: console,
    artifacts, // ArtifactSink: where evidence crops are saved
    recordPass: (pass) => passes.push(pass), // optional: verified passes
  };
  const findings = await engine.run(ctx); // Finding[] on app://<appId>/<screen>
}
```

## Rules

| Rule                          | WCAG                              | Tier           | What it catches                                                         |
| ----------------------------- | --------------------------------- | -------------- | ----------------------------------------------------------------------- |
| `native/missing-label`        | 1.1.1, 4.1.2                      | `violation`    | A control (or an exposed image) with no label and no text inside it.    |
| `native/label-in-name`        | 2.5.3                             | `likely`       | A developer-set label that does not contain the control's visible text. |
| `native/duplicate-label`      | 2.4.6                             | `needs-review` | Several controls on one screen with the same label.                     |
| `native/missing-role`         | 4.1.2                             | `likely`       | A tappable element that exposes no role.                                |
| `native/swipe-order`          | 1.3.2                             | `needs-review` | The screen reader reads an element after one drawn below it.            |
| `native/target-size`          | 2.5.8                             | `likely`       | Touch targets that are too small.                                       |
| `native/contrast`             | 1.4.3                             | `likely`       | Text with too little contrast against its background.                   |
| `native/text-scaling`         | 1.4.4                             | `likely`       | Text that is cut off or does not grow at larger system text sizes.      |
| `native/orientation-lock`     | 1.3.4                             | `needs-review` | A screen that stays in portrait when the device is rotated.             |
| `native/keyboard-unreachable` | 2.1.1                             | `likely`       | A control an external keyboard cannot reach (Android).                  |
| `native/keyboard-trap`        | 2.1.2                             | `likely`       | Keyboard focus that cannot leave an element (Android).                  |
| `native/focus-order`          | 2.4.3                             | `needs-review` | A keyboard focus order that jumps around the screen (Android).          |
| `native/focus-visible`        | 2.4.7                             | `likely`       | Keyboard focus that is not visible (Android).                           |
| `native/platform-audit`       | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | `likely`       | Issues from Xcode's own accessibility audit (iOS).                      |

The keyboard rules read a Tab walk of at most `native.maxTabStops` presses. When the walk used them all without cycling back or getting stuck, it was cut: the engine reports `cap` for each keyboard rule on that screen. The run is then `partial` and the screen loses its page hash, so findings there are not marked fixed by their absence. Raising `native.maxTabStops` (more presses, so a longer scan) trades that back.

A walk that gets stuck (focus stays on one control, or on nothing, for 6 presses in a row) ends early without reaching the rest of the screen. The engine then reports `incomplete` for `native/keyboard-unreachable` on that screen, so an unreachable finding there is not marked fixed either; raising `native.maxTabStops` doesn't help, because the walk stopped where focus got stuck, not at the limit (focus stuck on a control while the screen has others is a `native/keyboard-trap` finding).

The structure rules (labels, roles and reading order) run on the screen as it opens: portrait, default text size. Each rule has a page in [`docs/rules/native/`](../../../docs/rules/native/); the code is in [`src/rules/`](src/rules/). How native scanning works, and its limits: [Native app scanning](../../../docs/native.md).

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (rules reference, configuration, how coverage is measured)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/native

## Development

```sh
pnpm nx test @clear-a11y/engine-native        # unit tests: plain-data trees and captures, no device
pnpm nx run bench:run -- --filter=native      # score the rules on recorded captures (no device)
```

Native rules are written by hand in `src/rules/` (the rule generator scaffolds web rules). Each rule needs unit tests, a rule page in `docs/rules/native/`, a seeded barrier and a correct pattern in the fixture app (`fixtures/native/app`), and an entry in `fixtures/expected-native/`.
