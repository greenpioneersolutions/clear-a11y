# PDF checks

Sites link annual reports, forms, menus and guides as PDFs, and repos keep them next to the code. Clear A11Y can check them with [veraPDF](https://verapdf.org), the open-source PDF validator from the PDF Association and the Open Preservation Foundation. PDF findings land in the same report, SARIF and HTML as your pages, each with a WCAG criterion, a tier and the veraPDF rule behind it.

PDF checks are **off by default**: they need veraPDF, and veraPDF needs Java. Turn them on with `"engines": { "pdf": true }` in the config file, or run only them with `--engines pdf`.

```sh
clear-a11y scan https://example.org/reports --config clear-a11y.json   # with "engines": { "pdf": true }
clear-a11y scan https://example.org/reports --engines pdf              # PDF checks only
clear-a11y scan ./my-repo                                              # repo PDFs, with "engines": { "pdf": true }
```

## Install veraPDF

1. Install Java 11 or later (for example [Eclipse Temurin](https://adoptium.net)).
2. Install the veraPDF command line from [verapdf.org/software](https://verapdf.org/software/) (choose the CLI in the installer), or on macOS `brew install verapdf`.
3. Check it runs: `verapdf --version`.

Clear A11Y looks for `verapdf` on the `PATH`. If it is somewhere else, set `pdf.verapdf` to its path. If veraPDF or Java is missing, the scan prints one line and carries on without PDF checks:

```text
PDF checks skipped: veraPDF not found ("verapdf"). Install it from https://verapdf.org/software/ (it needs Java 11 or later) or set pdf.verapdf to its path.
```

## Turn it on

```json
{
  "engines": { "pdf": true },
  "pdf": { "maxDocuments": 20 }
}
```

| Option             | Default           | What it does                                                                                          |
| ------------------ | ----------------- | ----------------------------------------------------------------------------------------------------- |
| `engines.pdf`      | `false`           | Turn PDF checks on.                                                                                   |
| `pdf.verapdf`      | `verapdf`         | Path to the veraPDF command.                                                                          |
| `pdf.profile`      | built-in PDF/UA-1 | A veraPDF profile file to use instead, such as the experimental WCAG 2.2 machine profile (see below). |
| `pdf.sameOrigin`   | `true`            | Only check PDFs on the same origin as the page that links them.                                       |
| `pdf.maxDocuments` | `20`              | Upper limit on PDFs checked per scan.                                                                 |
| `pdf.maxBytes`     | `25000000`        | PDFs larger than this are skipped.                                                                    |
| `pdf.timeoutMs`    | `120000`          | Time limit for one veraPDF run.                                                                       |

## What gets checked

- **PDFs linked from scanned pages:** links, image-map areas, `<embed>`, `<object>` and `<iframe>` whose URL ends in `.pdf` or whose `type` is `application/pdf`. Each PDF is checked once per scan, from the page's default state. Downloads go through the scan's browser, with its cookies (PDFs behind a login work) and its egress guard on servers. PDFs on other origins are left alone unless you set `pdf.sameOrigin: false`.
- **PDFs in a repo:** `clear-a11y scan <folder>` checks every `*.pdf` in the repo (not `node_modules`, `dist`, `build` or hidden folders) and reports findings at the file.

Each PDF shows up under **Pages scanned** in the report, with the reason when it could not be checked (not found, not a PDF, too large, damaged or encrypted).

## Findings

Findings are reported on the PDF itself (its URL, or `repo:<path>`), so a PDF linked from ten pages is reported once. Each finding says where in the PDF (`page 2`, or `document` for metadata and the tag tree), and its evidence lists the veraPDF rules that failed (`7.3-1`), how often, and the PDF objects involved.

| Rule                                                      | WCAG         | Tier        |
| --------------------------------------------------------- | ------------ | ----------- |
| [`pdf/figure-alt`](rules/pdf/figure-alt.md)               | 1.1.1        | `violation` |
| [`pdf/alt-text`](rules/pdf/alt-text.md)                   | 1.1.1        | `likely`    |
| [`pdf/untagged`](rules/pdf/untagged.md)                   | 1.3.1        | `likely`    |
| [`pdf/tag-structure`](rules/pdf/tag-structure.md)         | 1.3.1        | `likely`    |
| [`pdf/table-structure`](rules/pdf/table-structure.md)     | 1.3.1        | `likely`    |
| [`pdf/list-structure`](rules/pdf/list-structure.md)       | 1.3.1        | `likely`    |
| [`pdf/heading-structure`](rules/pdf/heading-structure.md) | 1.3.1        | `likely`    |
| [`pdf/document-title`](rules/pdf/document-title.md)       | 2.4.2        | `likely`    |
| [`pdf/tab-order`](rules/pdf/tab-order.md)                 | 2.4.3        | `likely`    |
| [`pdf/link`](rules/pdf/link.md)                           | 2.4.4, 4.1.2 | `likely`    |
| [`pdf/language`](rules/pdf/language.md)                   | 3.1.1        | `likely`    |
| [`pdf/language-of-parts`](rules/pdf/language-of-parts.md) | 3.1.2        | `likely`    |
| [`pdf/form-field`](rules/pdf/form-field.md)               | 4.1.2        | `likely`    |
| [`pdf/wcag-machine`](rules/pdf/wcag-machine.md)           | as named     | `likely`    |

Only a tagged figure without alternative text is a `violation`, safe to fail CI on. The other checks are deterministic too, but the PDF can sometimes meet the criterion another way (a title in the document properties rather than the metadata, a tab order that already follows the structure), so they are `likely`.

PDF/UA requirements that have no sound WCAG equivalent (embedded fonts, Unicode mappings, the PDF/UA identifier, XFA forms) are not reported as findings. The scan log says how many failed; run veraPDF itself for the full PDF/UA report.

## The WCAG 2.2 machine profile

veraPDF's command line has no built-in WCAG profile. The [veraPDF-validation-profiles](https://github.com/veraPDF/veraPDF-validation-profiles) repository has an experimental WCAG 2.2 machine profile (`PDF_UA/WCAG-2-2-Machine.xml`) that runs most PDF/UA-1 checks plus a few of its own (contrast, text resize, reflow, link purpose). To use it, download the file and point `pdf.profile` at it:

```json
{ "engines": { "pdf": true }, "pdf": { "profile": "profiles/WCAG-2-2-Machine.xml" } }
```

Its own checks are reported as [`pdf/wcag-machine`](rules/pdf/wcag-machine.md) with the criterion they name. It is experimental upstream, so it is opt-in here too.

## Limits

veraPDF checks structure, not meaning. A PDF with no findings has no machine-detectable failures; it is not proven accessible. A person still needs to check:

- that alternative text describes what each image shows or does;
- that the reading order and tag order match what a sighted reader follows;
- that headings, lists and tables are tagged as what they look like;
- colour contrast and text in images (scanned pages need OCR, then tagging);
- that form fields have useful names and instructions.

Tagged figures are reported for the whole document, not a page: veraPDF gives no page for problems in the tag tree. The evidence keeps the PDF object number.

## In CI and in Playwright tests

- GitHub Actions: install Java (`actions/setup-java`) and the veraPDF CLI before the scan, as Clear A11Y's own [CI workflow](../.github/workflows/ci.yml) does with the [setup-verapdf action](../.github/actions/setup-verapdf/action.yml) (a pinned, checksummed release, cached between runs).
- The [Playwright fixture](playwright.md) runs PDF checks in place, on the test's page, when `config: { engines: { pdf: true } }` is set, because they only read the page.

How this was decided, and what we left out: [ADR 0023](adr/0023-pdf-checks-verapdf.md).
