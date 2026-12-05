# ADR 0022: PDF checks with veraPDF

- Status: Accepted
- Date: 2026-12-05

## Context

Sites link annual reports, forms, menus and guides as PDFs, and repos keep them in `docs/` or `public/`. Human audits test them; Clear A11Y could not. Writing our own PDF accessibility checker would mean parsing PDF structure trees, fonts and content streams: years of work that already exists.

[veraPDF](https://verapdf.org) is the open-source validator built by the PDF Association and the Open Preservation Foundation (GPLv3 or MPLv2+). It ships a machine-readable PDF/UA-1 (ISO 14289-1) profile: the checks a machine can decide in the Matterhorn Protocol. It runs on Java.

Constraints: contributors build and test offline without Java (AGENTS.md principle 5); the runner coordinates engines and engines never import each other; page and repo content are untrusted; only same-origin, user-listed targets are fetched, through the egress guard when one is configured; the Finding schema is a public API; `violation` must stay at or above 0.95 precision.

What we checked about veraPDF 1.30.4 (the current release):

- `verapdf --list` offers PDF/A, PDF/UA-1 (`ua1`), PDF/UA-2 (`ua2`) and WTPDF profiles. **No WCAG profile is built in.**
- A "WCAG 2.2 machine" profile exists in the [veraPDF-validation-profiles](https://github.com/veraPDF/veraPDF-validation-profiles) repository (`PDF_UA/WCAG-2-2-Machine.xml`), marked experimental. It loads with `--profile <file>` and runs most PDF/UA-1 checks plus a few checks of its own named after success criteria (1.3.1, 1.4.3, 1.4.4, 1.4.10, 2.4.9, 4.1.2).
- `--format json` gives, per file, the failed rules (`specification`, `clause`, `testNumber`, `description`, `object`) and each failed check's object path (`root/document[0]/pages[1](9 0 obj PDPage)/...`). Page indexes are 0-based; checks on the structure tree or metadata have no page.

## Decision

### Engine and opt-in

A new engine, `@clear-a11y/engine-pdf` (`type:engine`, `publish:public`), generated with the engine generator. It is **off by default**: `engines.pdf: false`, turned on with `engines.pdf: true` in the config or `--engines pdf` on the command line. It calls the veraPDF command line; veraPDF is not a dependency.

- Profile: the built-in PDF/UA-1 profile (`--flavour ua1`). `pdf.profile` points veraPDF at another profile file instead; the experimental WCAG 2.2 machine profile is the documented use. We don't bundle it: it is experimental, changes upstream, and would make us redistribute veraPDF's profile files.
- Missing veraPDF or Java: the engine logs one line (`PDF checks skipped: veraPDF not found ("verapdf"). Install it from https://verapdf.org/software/ ...`) once per scan and reports nothing. It never fails a scan. A veraPDF crash or timeout marks the PDF's row in "Pages scanned" with the error instead.

### Discovery

- **Linked from pages:** in the default state at the first viewport (once per page), the engine reads the page's links, areas, embeds, objects and iframes and keeps URLs whose path ends in `.pdf` or whose `type` is `application/pdf`. Same origin only by default (`pdf.sameOrigin`), at most `pdf.maxDocuments` (20) per scan, each PDF once per scan.
- **Downloads** use the page's browser context (`page.context().request`): the same cookies (PDFs behind a login work) and the same network path, so the egress guard checks every request and redirect (verified: a request to a private address through the guard gets its 403). A redirect to another origin, a non-PDF response or a file over `pdf.maxBytes` (25 MB) is not checked, and the reason is shown on the PDF's row.
- **In repos:** `scanRepo` lists `*.pdf` files (the repo walker: no symlinks, no `node_modules`, `dist`, dot folders) and validates them in one veraPDF run.

### Findings

- Reported **on the PDF**, not on the linking page: `page = { url: <pdf url> | repo:<path>, state: 'document', viewport: 'none' }`. A PDF linked from ten pages is one set of findings (ids are stable per PDF), and the report lists it among the scanned pages. Repo PDFs carry `source: { file, line: 1 }`.
- One finding per Clear A11Y rule and location: `target.selector` is `page N` when veraPDF names a page, else `document`. Evidence (`evidence.data`) keeps the PDF URL, the PDF page, the linking page, the profile and, per veraPDF rule, its id (`7.3-1`), specification, description, failure count and up to five object paths.
- veraPDF rules are grouped into 14 rules (`pdf/figure-alt`, `pdf/untagged`, `pdf/document-title`, `pdf/language`, ...), each mapped to WCAG only where W3C's PDF techniques tie the requirement to a criterion (PDF1 to 1.1.1; PDF6, PDF9, PDF21 to 1.3.1; PDF18 to 2.4.2; PDF16 to 3.1.1; PDF19 to 3.1.2; PDF11 and PDF13 to 2.4.4 and 4.1.2; PDF10 and PDF12 to 4.1.2; PDF3 to 2.4.3). The table is `PDF_UA1_MAP` in `packages/engines/pdf/src/lib/mapping.ts`. The WCAG machine profile's own checks keep the criterion they name (`pdf/wcag-machine`).
- PDF/UA requirements with no sound one-to-one criterion (embedded fonts, ToUnicode maps, the PDF/UA identifier, XFA, encryption flags, optional content) are **not** reported as WCAG findings. The engine logs how many failed and which, and points to veraPDF for the full PDF/UA report.
- Tiers: `pdf/figure-alt` is a `violation` (a Figure tag is content the author declared meaningful; no alternative is a 1.1.1 failure without judgment, like axe-core's `image-alt`). Every other PDF rule is `likely`: the check is deterministic, but the PDF can sometimes meet the criterion another way (a title in the document information dictionary, a tab order that already follows the structure), or the PDF/UA rule is stricter than WCAG.

### Runner, benchmark, CI

- `Engine` gains an optional `takeDocuments?(): ScannedPage[]`. The runner calls it after each page so checked PDFs appear in the report's "Pages scanned" (with their error, if any). This adds no field to the Finding or ScanResult schema.
- `LAYERS` gains `pdf`. The benchmark adds a separate PDF section, like the repo layer: fixture PDFs in `fixtures/site/pdf/`, built by a dependency-free script (`fixtures/scripts/build-pdfs.mjs`, our own Type 3 font, so every byte is ours), linked from fixture pages, and scored against `fixtures/expected-pdf/*.json` by PDF page (or document) and success criterion. Without veraPDF the section says it was skipped, and the site numbers never depend on it.
- CI installs Java and veraPDF (pinned release, from the veraPDF download site) only in a separate PDF job, which runs the PDF integration tests and the PDF benchmark. Every other job, and every contributor without Java, builds and tests everything; the PDF integration tests skip with a reason.

## Consequences

- Teams get PDF findings in the same report, SARIF and HTML as their pages, with a WCAG criterion, a tier and the veraPDF rule behind each.
- **Limits, stated in the guide:** veraPDF checks structure, not meaning. It can't tell whether alt text describes the image, whether the reading order makes sense, whether headings match the visual layout, colour contrast (the experimental WCAG profile tries), or whether a scanned image of text needs OCR. A PDF that passes is not an accessible PDF; it has no machine-detectable PDF/UA failures. Human review remains necessary.
- Figures are reported at the document level: veraPDF gives no page for structure-tree checks. The evidence keeps the object number.
- The interactive engines' page loads and the Playwright fixture's named states don't re-check PDFs (default state only). The Playwright fixture runs it in place when `config.engines.pdf` is set, because it is read-only.
- `Engine.takeDocuments` is an addition to `@clear-a11y/browser`'s public `Engine` interface (optional, so existing engines are unaffected). Changelog: new optional engine hook, new config section `pdf`, new toggle `engines.pdf`, new layer `pdf`.
- Follow-ups: the WCAG machine profile once veraPDF bundles it; PDF/UA-2 mapping; AI review of PDF alt text and reading order; resolving the page of structure-tree failures by reading `/Pg` ourselves.

## Alternatives considered

- **Our own PDF checks** (pdf.js or pdf-lib): years of work to match veraPDF's coverage, and a large dependency for an opt-in layer.
- **veraPDF's REST server or Docker image as the default:** a network service or Docker for contributors; the CLI is simpler. CI could use the `verapdf/cli` image instead of the installer, but the installer keeps the job like a user's machine.
- **Reporting every PDF/UA failure as a WCAG finding:** inflates findings with file-format issues that don't map to a criterion, and makes the tier meaningless.
- **Findings on the linking HTML page with the link as target:** the same PDF linked from many pages would produce many copies, and repo PDFs have no linking page.
- **`violation` for every deterministic check:** precision of `violation` would drop on PDFs that meet a criterion another way (a title in the info dictionary, tab order already in structure order).
- **Including PDF issues in the site benchmark:** the site numbers would then depend on whether veraPDF is installed.
