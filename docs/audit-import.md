# Score Clear A11Y against your own audit

Our published benchmark uses test pages, ours and other people's. The number that matters to your team is how much of **your** last human audit Clear A11Y finds on **your** pages. `clear-a11y bench import-audit` measures that on your machine. Nothing is uploaded, no analytics event is sent and no AI provider is called.

```sh
clear-a11y bench import-audit audit.csv                     # scans the audited pages, writes audit-results/
clear-a11y bench import-audit audit.csv --mapping audit-results/mapping.json   # after you confirm matches
clear-a11y bench import-audit audit.csv --report .clear-a11y/report.json       # reuse an existing scan
```

## 1. Sanitize the audit first

An audit report often holds things that shouldn't sit in a CSV on a laptop, let alone in a repository. Before importing, reduce each issue to the five fields below and remove:

- **People:** auditor and tester names, screen reader user names, email addresses, ticket assignees.
- **Customer data:** account numbers, names or addresses visible in screenshots or quoted page text. The import doesn't take screenshots; delete them.
- **Internal references:** ticket ids and links to private trackers (you may keep a neutral `id` such as `A-17`).
- **Hosts you don't want written down:** if the URL itself is sensitive (an internal admin host, a staging name), save the page instead (step 2) and use the saved file's path.
- **Commercial terms:** audit fees, contract numbers, vendor scoring.

Keep the description factual and short ("Price text has too little contrast"). Store the sanitized file and the results outside public repositories. If a finding becomes a public fixture or bug report, reduce it again to a minimal HTML reproduction, as [CONTRIBUTING.md](../CONTRIBUTING.md) asks.

## 2. The format

A `.csv` file with a header row, or a `.json` file holding an array (or `{ "issues": [...] }`):

| Field         | Required | What it is                                                                                                                                                             |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`        | yes      | The page's URL (`https://…`), or a saved copy of the page: a `.html` file path relative to the audit file, inside its folder.                                          |
| `sc`          | yes      | The WCAG 2.2 success criteria, for example `1.4.3` or `1.4.3; 1.4.11`. Text around the numbers is ignored (`WCAG 1.4.3 Contrast` works). The first is the primary one. |
| `description` | yes      | What the auditor found.                                                                                                                                                |
| `selector`    | no       | A CSS selector for the element. Alternatives separated by `\|`.                                                                                                        |
| `severity`    | no       | Your audit's severity label (any text). Recall is also reported per severity.                                                                                          |
| `id`          | no       | Your own id for the issue. Defaults to `row-<n>`.                                                                                                                      |

Column names are not case-sensitive, and `url`, `criterion`, `success criterion` and `issue` are accepted for `page`, `sc` and `description`. Every problem in the file is reported at once, with its row.

```csv
page,sc,description,selector,severity
https://shop.example/cart,1.4.3,Price text is too light,.cart .price,high
https://shop.example/cart,2.4.7,No visible focus on Checkout,,medium
saved/home.html,1.1.1,Logo has no text alternative,header img,high
```

**Saved pages.** Use "Save page as… → Web page, complete" (or `wget --page-requisites`) and put the files next to the audit file. They are served from a local server on 127.0.0.1. Pages that need a login are easiest this way: save them while signed in, then remove personal data from the saved HTML.

## 3. How issues are matched

A finding can only match an issue on the **same page** that **shares a success criterion**. Then:

- **With a selector**, the finding's element must match it (the same rule as the benchmark: equal, or one selector contains the other as a whole part). The issue is **matched** or **missed** automatically.
- **Without a selector**, a shared criterion on the same page is a candidate, not proof: a page can have several contrast problems. These issues are written to `mapping.json` with their candidate findings. A person sets `match` to the id of the finding that reports the issue, or to `"none"`, then runs the import again with `--mapping`. Until then the issue is **pending**.
- With no finding on the page sharing the criterion, the issue is **missed**.

Decisions in the mapping file are kept on every run. Finding ids are stable across scans, so a confirmed match still counts after a rescan; if that finding disappears, the issue goes back to pending.

## 4. What you get

`audit-results/score.md` (and `score.json`):

- **Recall over decided issues:** matched ÷ (matched + missed).
- **Pending** issues, and the recall range they allow: the lowest (all pending missed) to the highest (all matched).
- Recall **by success criterion** and **by severity**, and which engine layers found the matched issues.
- **Findings not in the audit**, by tier. An audit is a sample, not a full list, so these are not counted as false positives. Review the `violation`s: each is either something the audit missed or a false positive worth [reporting](../CONTRIBUTING.md).

Use `--engines static,keyboard` to score a subset of engines, for example to compare with an axe-core-only baseline (`--engines static`).
