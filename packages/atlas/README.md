# @clear-a11y/atlas

The Atlas store ([RFC 0003](../../docs/rfcs/0003-atlas.md)): every scan from every client in one SQLite database, with page history and the status of each finding (open, fixed or not re-checked). It is private and used by the Clear A11Y server. Route handlers, search and the site map build on it in later steps.

It needs Node's built-in `node:sqlite` (Node 22.13 or later). Reports stay files; the store keeps what history, the lifecycle and search need.

## Example

```ts
import { importIndex, openAtlasStore } from '@clear-a11y/atlas';

const store = await openAtlasStore('.clear-a11y/atlas.db');
const { imported, problems } = await importIndex(store, '.clear-a11y/index.jsonl');
const open = store.findingStatuses({ status: 'open', tier: 'violation' });
const [latest, previous] = store.pageHistory('https://example.com/pricing');
if (latest && previous) {
  const diff = store.compareScans(previous.scanId, latest.scanId, {
    url: 'https://example.com/pricing',
  });
}
store.close();
```

## What it does

- **Ingest** (`store.ingest`): validates `report.json` with the core schema and its [RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md) index entry, and stores it under the SHA-256 of the report text. Repeating an ingest is safe: the same report never makes two scans.
- **URL normalization** (`normalizeUrl`): lowercases the host, drops fragments, default ports and tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid` and similar), treats `/a` and `/a/` as one page, and sorts the rest of the query. Repo paths and `app://` targets are kept as they are, with no site.
- **Finding status** (`replayFindingStatus`): replays every scan of a page at each viewport. A finding missing from a later scan becomes `fixed` only when that scan comes from a lifecycle source (not the extension or the desktop app, ADR 0031), wasn't narrowed to some engines or pages, loaded the finding's page, state and viewport, had no engine error or unfinished work there, and, for `ai/`, `pdf/` and `persona/` findings, finished that family. A retest that lists it as fixed also counts. Otherwise the finding is `not-rechecked`. Deleting a scan rebuilds the statuses of its pages.
- **History and comparisons**: `pageHistory` lists a page's versions, newest first: one per scan and viewport, with counts by tier and how each state was covered. `scanFindings` shows what one scan reported, whole or for one page. `compareScans` compares any two stored scans, whole or for one page, with core's `diffScans` ([ADR 0006](../../docs/adr/0006-run-diff.md)). A finding gone from the later scan is listed as fixed only under the finding-status rules above; otherwise it's `unverified`.
- **Imports**: `importIndex` loads a project's scan index and its reports. `importReportFolder` loads report folders from before the index existed. Those scans open findings but never mark one fixed. Importing the index later upgrades them.

Nothing here produces findings or changes tiers.
