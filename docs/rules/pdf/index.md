---
engine: engine-pdf
---

# PDF documents (veraPDF)

The PDF layer checks PDFs linked from scanned pages and PDFs kept in a repo with [veraPDF](https://verapdf.org)'s PDF/UA-1 profile, the machine-checkable part of the Matterhorn Protocol. It is off by default, because it needs veraPDF and Java: see [PDF checks](../../pdf.md) to install and turn it on.

veraPDF's checks are grouped into the rules below, each mapped to a WCAG success criterion only where W3C's PDF techniques tie the requirement to one. PDF/UA requirements without a sound WCAG equivalent (embedded fonts, Unicode mappings, the PDF/UA identifier) are not reported as findings. Findings are reported on the PDF itself, at `page N` or `document`.

Only `pdf/figure-alt` is a `violation`. The rest are `likely`: deterministic checks, but the PDF can sometimes meet the criterion another way.

veraPDF checks structure, not meaning: a PDF without findings still needs a person to check alt text quality, reading order and contrast. Why and how: [ADR 0023](../../adr/0023-pdf-checks-verapdf.md).
