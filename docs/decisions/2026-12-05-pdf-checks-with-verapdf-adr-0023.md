## 2026-12-05: PDF checks with veraPDF (ADR 0023)

- **Decision:** New engine `@clear-a11y/engine-pdf` (engine generator), read-only and off by default (`engines.pdf: false`, `--engines pdf`). It runs the veraPDF command line with the built-in PDF/UA-1 profile; `pdf.profile` swaps in another profile file. See [ADR 0023](../adr/0023-pdf-checks-verapdf.md).
- **Decision:** veraPDF 1.30.4 has no built-in WCAG profile (checked with `verapdf --list`). The experimental WCAG 2.2 machine profile from veraPDF-validation-profiles works with `--profile` (checked against the fixture PDFs); it is documented as an opt-in, not bundled.
- **Decision:** Without veraPDF or Java the engine logs one line per scan and reports nothing; it never fails a scan. veraPDF errors and unreadable PDFs show on the PDF's row in "Pages scanned".
- **Decision:** Findings are reported on the PDF (`state: 'document'`, `viewport: 'none'`), one per rule and PDF page (or `document`), so a PDF linked from many pages is reported once. Repo PDFs are `repo:<path>` with `source.line` 1.
- **Decision:** 14 grouped rules; WCAG mapping only where W3C's PDF techniques support it (`PDF_UA1_MAP`). Font, Unicode, identifier, XFA and encryption requirements are logged, not reported. Only `pdf/figure-alt` is a `violation`.
- **Why:** Reuse the PDF Association's validator instead of writing our own; keep contributors Java-free; keep `violation` precision.
- **Alternatives:** Our own checks with pdf.js; reporting every PDF/UA failure; findings on the linking page; PDF issues in the site benchmark.
