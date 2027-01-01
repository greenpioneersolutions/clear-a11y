# @clear-a11y/ui

Preact components, design tokens and the report app shared by the Clear A11Y HTML report and Atlas ([RFC 0003](../../docs/rfcs/0003-atlas.md)).

## What's in it

- **Colour tokens** (`COLORS`): light and dark palettes, unit tested for WCAG AA (text 4.5:1, non-text 3:1).
- **Search** (`tokenize`, `buildSearchIndex`, `searchIndex`): a small prefix index the reporter builds when it writes a report, and the browser queries offline.
- **Findings helpers** (`groupFindings`, `filterByTier`, `paginate`, `parseRoute`, `formatRoute`).
- **The report app** (`REPORT_APP_JS`, `SHELL_CSS`): the script and layout the HTML report embeds. Sidebar, Findings in three panes with paging and a Group switch (Problem, Page, WCAG), the server-rendered sections (Summary, Pages, Review, Recorded flows, Since your last report) as views, and ⌘K / Ctrl+K search.

The package's main export has no DOM or Preact code, so Node packages such as `@clear-a11y/reporter` can import it.

## Install

```sh
pnpm add @clear-a11y/ui
```

## Example

```ts
import { buildSearchIndex, searchIndex } from '@clear-a11y/ui';

const index = buildSearchIndex([
  {
    kind: 'view',
    title: 'Review queue',
    subtitle: '3 questions',
    href: '#review-queue',
    text: 'needs review',
  },
]);
searchIndex(index, 'rev'); // [{ kind: 'view', title: 'Review queue', ... }]
```

## Changing the report app

The app's source is in `src/report-app/` and `src/components/`. It ships as a generated string, so after changing it run:

```sh
pnpm nx run ui:bundle-report-app
```

A unit test fails when `src/report-app.generated.ts` doesn't match a fresh build. The app must stay usable by keyboard and screen reader and pass the report dogfood scan (`apps/cli/test/report-dogfood.integration.test.ts`) with zero findings. See [docs/reports.md](../../docs/reports.md).

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/ui
