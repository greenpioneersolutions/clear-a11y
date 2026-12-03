# ADR 0004: Finding-linked accessibility knowledge API

- Status: Proposed
- Date: 2026-12-03

## Context

Agents and CLI users need deterministic, actionable explanations tied to the exact Clear A11Y finding they are fixing. Rule metadata, repository-authored rule guidance, WCAG metadata, seeded-fixture benchmark results, and executable widget contracts previously lived in separate surfaces. Runtime parsing in each app would drift, and external standards ingestion would add licensing, network, and trust risks.

## Decision

Add public package `@clear-a11y/knowledge`. A cacheable build-time generator produces validated schema-version-1 `index.json` from registered `allRules()`, repository rule documents, core WCAG metadata, committed benchmark data, and repository-owned widget contract metadata. The package exports the JSON subpath, Zod schemas, readonly types, exact rule/WCAG/pattern queries, literal bounded lookup, filters, and the fixed non-conformance notice.

Add MCP tools `explain_rule`, `lookup_wcag`, `fix_guidance`, `aria_pattern`, and `list_rules`, plus JSON resources `clear-a11y://rules/{id}` and `clear-a11y://wcag/{sc}`. `fix_guidance` joins only an exact canonical finding in the bounded in-memory scan store and preserves tier and evidence. Add `clear-a11y explain <registered-rule-id|exact-SC>` as a thin CLI renderer over the same package.

Schema version 1 permits additive optional fields and new records. Removing or renaming fields, changing field types or required fields, or changing lookup ranking semantics requires a new schema version and release note. Before 1.0, breaking package/MCP/CLI changes require at least a minor fixed-workspace release; after 1.0 they require a major release. Removed WCAG criteria remain explicit rather than disappearing. The Finding schema is unchanged.

All indexed prose is existing repository-owned content. Generation performs no network access and does not ingest or adapt W3C/APG prose; authoritative standards URLs are links only. New widget summaries derive from executable repository contracts. Scanned finding content is untrusted and is never part of the lookup corpus. Seeded-fixture coverage is evidence about fixtures, never a page pass or conformance result. MCP remains stdio-only and calls no model/provider.

## Consequences

MCP and CLI share one deterministic public contract, package tarballs carry one validated asset, and source/doc/fixture drift fails generation. Consumers must run the declared Nx generation edge before build. Ranking changes and incompatible schema changes are public API changes and must be called out in the changelog. Rollback before publication removes the package and consumers; after publication it requires a normal corrective release rather than mutating a tarball.

## Alternatives considered

- MCP-owned index: rejected because CLI and future consumers would duplicate knowledge and ranking.
- Runtime Markdown parsing: rejected because it is slower, requires repository source in public packages, and moves drift failures into user runs.
- Remote standards ingestion or semantic/model search: rejected because it adds network, provenance, licensing, privacy, and nondeterminism concerns.
