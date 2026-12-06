# @clear-a11y/engine-native

Checks native iOS and Android app screens (accessibility tree, screenshots, font scaling, keyboard) captured through Appium.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-native
```

## Usage

```ts
import { createNativeEngine } from '@clear-a11y/engine-native';

const engine = createNativeEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

## Rules

See [`src/rules/`](src/rules/) and the rule pages in [`docs/rules/native/`](../../../docs/rules/native/).

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference, configuration, how coverage is measured)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/native

## Development

```sh
pnpm nx test @clear-a11y/engine-native              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-native  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=native --name=<rule-name> --wcag=<sc>`.
