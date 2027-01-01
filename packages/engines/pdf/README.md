# @clear-a11y/engine-pdf

Checks PDFs for accessibility with [veraPDF](https://verapdf.org): PDFs linked from scanned pages, and PDFs kept in a repo. Findings carry a WCAG success criterion (where the mapping is sound), a tier, the PDF page and the veraPDF rule behind them.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly. In Clear A11Y, turn it on with `"engines": { "pdf": true }` or `--engines pdf`.

## Requirements

veraPDF's command line (`verapdf`, from [verapdf.org/software](https://verapdf.org/software/) or `brew install verapdf`) and Java 11 or later. veraPDF is not a dependency of this package: without it, the engine logs one line and reports nothing.

## Install

```sh
pnpm add @clear-a11y/engine-pdf
```

## Usage

```ts
import { createPdfEngine } from '@clear-a11y/engine-pdf';

const engine = createPdfEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
const checked = engine.takeDocuments(); // the PDFs it checked, as scanned pages
```

Check local files without a browser:

```ts
import { checkPdfFiles, createVeraPdfValidator } from '@clear-a11y/engine-pdf';

const { findings, documents } = await checkPdfFiles(
  [{ path: 'docs/guide.pdf', url: 'repo:docs/guide.pdf' }],
  createVeraPdfValidator(), // or { command: '/opt/verapdf/verapdf', profile: 'WCAG-2-2-Machine.xml' }
  console,
);
```

`parseVeraPdfReport` (veraPDF's `--format json`), `toPdfFindings` and `mapRule` are exported too, and are pure.

## Rules

See [`src/rules/`](src/rules/) and the rule pages in [`docs/rules/pdf/`](../../../docs/rules/pdf/). How it works and its limits: [PDF checks](../../../docs/pdf.md), [ADR 0023](../../../docs/adr/0023-pdf-checks-verapdf.md).

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (rules reference, configuration, how coverage is measured)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/pdf

## Development

```sh
pnpm nx test @clear-a11y/engine-pdf              # unit tests (no veraPDF needed: recorded reports)
pnpm nx test-integration @clear-a11y/engine-pdf  # against fixtures/site/pdf; skips the veraPDF tests without it
```
