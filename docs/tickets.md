# Ticket export: send findings to Jira, Azure DevOps or GitHub Issues

Most teams plan work in a ticket tracker. `clear-a11y issues` files Clear A11Y findings there, with the evidence a developer needs to fix them and the command that proves the fix. Running it again never files the same finding twice, and after a retest it can close the tickets that were fixed.

It supports **GitHub Issues**, **Jira Cloud**, **Azure DevOps Boards** and a **CSV file** for anything else.

## Quick start

```sh
# 1. Scan (keep report.json: it is the input)
clear-a11y scan https://staging.example.com/checkout --out audit-1

# 2. See what would be filed. Nothing is created: this is a dry run.
clear-a11y issues audit-1/report.json --tracker github --project acme/shop

# 3. File them
GITHUB_TOKEN=... clear-a11y issues audit-1/report.json --tracker github --project acme/shop --create
```

The dry run prints the plan. (The `keyboard` label and the assignee in this example come from [routes](#routing-project-labels-and-assignee) in a config file passed with `-c`.)

```text
Ticket export to GitHub Issues (acme/shop), dry run: nothing was created or changed.
Input: report.json (report, 4 finding(s); 4 at the chosen tiers).
Existing Clear A11Y tickets found: 1.

Would create 3:
  + [violation] Focus indicator not visible: "Contact" on /keyboard/focus-not-visible.html
      labels: clear-a11y, accessibility, keyboard · assignee: web-team-lead · project: acme/shop
  + [violation] Focus indicator not visible: "Pricing" on /keyboard/focus-not-visible.html
      labels: clear-a11y, accessibility, keyboard · assignee: web-team-lead · project: acme/shop
  + [likely] Clickable element not reachable by keyboard: "♡ Save to wishlist" on /keyboard/click-not-focusable.html
      labels: clear-a11y, accessibility, keyboard · assignee: web-team-lead · project: acme/shop

Would skip 1:
  = [violation] Focus indicator not visible: "Home" on /keyboard/focus-not-visible.html (already tracked as #12)

Run again with --create to do this.
```

Add `--show-body` to see each ticket body exactly as the tracker will receive it (Markdown for GitHub, Atlassian Document Format for Jira, HTML for Azure DevOps).

A dry run works without credentials. It then says it could not check existing tickets, so it may list tickets that already exist. With credentials it only reads.

## What goes in a ticket

Each ticket has:

- the finding's message, rule, WCAG success criteria (linked to the W3C Understanding documents), tier and confidence, and the engine that found it,
- the page, state and viewport, the element's selector, role and accessible name,
- the **source file and line** (and component) for repo findings,
- the **evidence**: the screenshot (attached in Jira and Azure DevOps; named in GitHub, whose API can't upload files), the keyboard focus path as a numbered list, the announcement, what a real screen reader said when the opt-in check confirmed the finding ("What VoiceOver said", [ADR 0015](adr/0015-real-screen-reader-confirmation.md)), the HTML snippet, the accessibility-tree snippet and the measurements,
- **how to fix it**: the finding's own fix, the rule's guidance with a code example, and links to the rule page and its correct-pattern fixture (the same guidance as `clear-a11y explain` and the MCP `fix_guidance` tool),
- **how to verify**: the `clear-a11y retest <report.json>` command (with `--repo .` for repo reports), and a re-scan of just that rule,
- when a reviewer confirmed the finding in [guided review](review.md), a **Review** line that says so (see [verdicts from guided review](#verdicts-from-guided-review)).

The title names the rule, the element and the page, for example `Focus indicator not visible: "Contact" on /checkout`.

Tickets never contain this machine's folders: the report path is written relative to where you ran the command, and repo commands use `.` (run them from the repo root).

## Which findings get a ticket

- **Tiers**: `violation` and `likely` by default. `needs-review` findings are questions for a person; add them with `--tier violation,likely,needs-review` if your team answers them in the tracker. A `needs-review` finding a reviewer confirmed in guided review is filed either way: its question was answered.
- **Review verdicts**: findings a reviewer marked not a problem in guided review are not filed. See [verdicts from guided review](#verdicts-from-guided-review).
- **Grouping**: one ticket per finding (`--group finding`, the default), one per rule per page, state and viewport (`--group rule-page`), or one per problem repeated across pages and components (`--group instance`, see below). A rule-per-page ticket lists up to 25 elements.

### One ticket for a problem repeated on many pages

Real sites repeat the same broken component on many pages: the header, the footer, a card, a form field from a design system. With `--group instance` (`tickets.group: "instance"`), Clear A11Y files **one ticket per problem**, not one per page:

```sh
clear-a11y issues audit-1/report.json -c clear-a11y.json --group instance --tracker github --create
```

Two findings are the same problem when they have the same rule and the same target signature: the source location when the scan knows it, else the element's HTML structure with text and ids removed, else its selector. This is the same instance key that [guided review](review.md#the-same-problem-on-many-pages) uses to let you judge a repeated problem once. The key leans toward splitting: two different elements never share a ticket, even if that sometimes means two tickets for one component.

An instance ticket has:

- a title such as `Focus indicator not visible: "Search" in 23 places on 9 pages`,
- the rule, WCAG criteria, highest tier and engine, and how the instances were matched (source location, HTML structure or selector),
- the first instance in full, with its evidence (only its screenshot is attached: the others show the same problem),
- **every instance**, one line each: page, state, viewport, element, tier and finding id (up to 100; the rest are counted),
- how to fix it and how to verify the fix, as in any ticket.

Its tracking key comes from the instance key, which leaves out the page, state, viewport and tier. So when the problem shows up on more pages in a later scan, the same ticket is found again: it is skipped, or rewritten with the longer list of instances with `--update`. A problem found on only one page gets a normal one-finding ticket with the same kind of key, so it is found again once it spreads.

With `--close-resolved`, an instance ticket is closed only when every instance is fixed. If one page is fixed and another still has the problem, or another page wasn't scanned again (a diff's `unverified` findings, a retest's `element-removed` or `not-verifiable` items), the ticket stays open.

- **Limit**: at most 50 new tickets per run (`--max`, `tickets.maxTickets`), so a wrong filter can't flood a tracker. The rest are listed as skipped.

### Verdicts from guided review

When someone has [reviewed the scan](review.md) with `clear-a11y review`, `issues` uses their verdicts:

```sh
clear-a11y review audit-1/report.json --out audit-1   # a tester agrees or disagrees with each finding
clear-a11y issues audit-1/report.json -c clear-a11y.json --tracker jira --create
```

```text
Review session 20261204-101500-1a2b3c4d: 3 finding(s) a reviewer marked not a problem are not filed; 12 filed finding(s) were confirmed by a reviewer.
```

| Verdict                       | What `issues` does                                                                                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Disagree** (`rejected`)     | Not filed, at any tier. With `--close-resolved`, an open ticket for it is closed with a comment that says a reviewer marked it not a problem. Without the flag, existing tickets are left alone.          |
| **Agree** (`confirmed`)       | Filed as usual, with a line in the ticket: "Confirmed by a reviewer (guided review session …, 2026-12-04)". A confirmed `needs-review` finding is filed even when `needs-review` is not one of the tiers. |
| **Skip**, or not reviewed yet | Nothing changes: the finding is filed or not by its tier, as without a review.                                                                                                                            |

**Problems repeated on many pages.** When the reviewer judged a [repeated problem](review.md#the-same-problem-on-many-pages) once and applied the verdict to every instance, the ticket says so: "Confirmed by a reviewer for all 23 instances of this problem, in one decision, spot-checked on 2 other instances". An instance ticket (`--group instance`) whose instances were judged one by one says how many were confirmed ("Confirmed by a reviewer: 5 of 9 instances") and marks each confirmed instance in its list. Instances a reviewer rejected are left out of the ticket, and the ticket says how many. With `--close-resolved`, a grouped ticket (rule per page, or instance) is closed only when every finding of it that is still present was rejected; one that is not rejected keeps it open.

**Issues the tester logged.** Issues a tester logged in guided review (**New issue**, rule `human/manual`) are filed with the findings, at tier `violation`, so the default tiers include them. Each ticket has the tester's description, the evidence captured when the issue was logged (the screenshot crop, the keyboard path, the accessibility tree and what the virtual screen reader says for the element and the items around it, under "Virtual screen reader", with a note that it is an offline model and not a specific screen reader; see [log an issue the scan missed](review.md#log-an-issue-the-scan-missed)) and a line: "Logged by a tester in guided review (session …, 2026-12-04): the automated scan did not report it." The ticket names the session, not the tester. A logged issue is tracked by its own key like any finding, so running `issues` again never files it twice. Logged issues are filed only from a session **of the same scan**: with `--review-session` pointing at a session of another scan, a note says how many were left out, and you file them with that scan's report. With `--close-resolved`, their tickets are never closed: nothing retests a logged issue.

```text
Review session 20261204-101500-1a2b3c4d: 3 finding(s) a reviewer marked not a problem are not filed; 12 filed finding(s) were confirmed by a reviewer. 2 issue(s) the tester logged are filed with the findings.
```

**Which session.** By default `issues` reads the most recently saved review session **of the same scan**: a session whose report finished at the same time and scanned the same targets as the input. It looks in `review/` next to the input file and in `.clear-a11y/review` (the review command's default folder). For a diff, that is a review of the diff's newer report. When several sessions reviewed the scan, it says which one it used.

- `--review-session <path>` uses another session folder (or its `session.json`). A session of an earlier scan works too: its verdicts are used only for findings whose evidence has not changed since (the same check that [carries verdicts forward](review.md#answered-before-verdicts-carried-from-an-earlier-review)). A note says how many changed; they are filed by their tier, as without a review.
- `--no-review-session` ignores review verdicts and logged issues.

A verdict never changes a finding's tier or a retest status ([ADR 0019](adr/0019-human-verdict-layer.md)): it only decides whether the finding is filed and what the ticket says. Tickets name the session and the day, not the tester: the tester's name is left out of every ticket body (GitHub Issues, Jira Cloud, Azure DevOps and CSV), including the measurements of issues they logged, and tickets never include the tester's notes on verdicts. The tester's name stays on the [audit report](review.md#output), which is the tester's own record. Sessions are read from your own folders; nothing else leaves the machine.

### Only new findings

Give it a diff or a retest result instead of a report, and it files only what is new:

```sh
clear-a11y diff last-week/report.json today/report.json --json > diff.json
clear-a11y issues diff.json -c clear-a11y.json --tracker jira --create

# or, after a retest
clear-a11y retest audit-1/report.json --out audit-2
clear-a11y issues audit-2/report.json -c clear-a11y.json --new-only --tracker jira --create
```

A diff files its `new` findings. A retest result files every current finding, or only the ones new since the previous report with `--new-only`. Existing tickets are skipped either way.

## No duplicates

Every ticket carries a **tracking key**: the finding id (a stable hash of the rule, selector, page, state and viewport), for rule-per-page tickets a hash of the rule, page, state and viewport, and for instance tickets `i` followed by the instance key.

| Tracker      | Where the key is                                                 | How existing tickets are found                       |
| ------------ | ---------------------------------------------------------------- | ---------------------------------------------------- |
| GitHub       | a hidden `<!-- clear-a11y:key=… -->` line at the end of the body | issues with the `clear-a11y` label (open and closed) |
| Jira         | a `clear-a11y-id-<key>` label                                    | JQL: `project = … AND labels = "clear-a11y"`         |
| Azure DevOps | a `clear-a11y-id-<key>` tag                                      | WIQL: `[System.Tags] CONTAINS 'clear-a11y'`          |
| CSV          | the `key` column                                                 | the rows of the existing file                        |

For each ticket Clear A11Y wants:

- **No ticket with its key**: create it.
- **An open ticket**: skip it, or rewrite its title and description with `--update` (`tickets.existing: "update"`). Comments, assignees and status are never touched.
- **A closed ticket**: skip it. A person closed it; if the barrier is back, reopen it by hand. (Clear A11Y never reopens tickets.)

Keep the `clear-a11y` label on tickets, and don't edit the hidden marker or the `clear-a11y-id-` label: they are how the ticket is found again.

## Close resolved tickets

```sh
clear-a11y retest audit-1/report.json --out audit-2
clear-a11y issues audit-2/report.json -c clear-a11y.json --close-resolved --tracker azure-devops --create
```

With `--close-resolved`, tickets whose findings the input marks fixed get a comment and are closed:

- from a **retest result**: findings with the status `resolved` or `resolved-differently`. `element-removed` and `not-verifiable` never close a ticket: they need a person.
- from a **diff**: findings in `fixed`, which means the newer scan checked the same page, state and viewport and the issue is gone. `unverified` findings never close a ticket.
- from a **review session** (any input): findings still present that a reviewer marked not a problem. The comment says so and names the session.

A grouped ticket (rule per page, or instance) closes only when none of its findings remains and none was left unchecked: an `unverified` finding of a diff, or a retest item that is not resolved, keeps it open. Closing means: GitHub `state: closed` (reason "completed"), the first Jira transition into the **Done** status category (`tickets.jira.doneCategory`), or the Azure DevOps state in `tickets.azureDevOps.closedState` (`Closed`; use `Done` for the Basic and Scrum processes).

## Set up a tracker

Settings go in the `tickets` section of the config file (`-c clear-a11y.json`). Credentials never do: the config names the **environment variables** that hold them, and Clear A11Y removes them from every error message. Jira and Azure DevOps always need this file, even for a dry run, because their site address (`tickets.jira.baseUrl`, `tickets.azureDevOps.orgUrl`) lives there; GitHub Issues and CSV work from flags alone.

```json
{
  "tickets": {
    "tracker": "jira",
    "labels": ["accessibility"],
    "routes": [
      { "rules": ["keyboard/"], "labels": ["keyboard"], "assignee": "5b10ac8d82e05b22cc7d4ef5" },
      { "files": ["src/checkout/"], "project": "CHK" }
    ],
    "jira": { "baseUrl": "https://acme.atlassian.net", "project": "A11Y" }
  }
}
```

### GitHub Issues

| Setting           | Default                  |
| ----------------- | ------------------------ |
| `github.repo`     | none: `owner/repo`       |
| `github.tokenEnv` | `GITHUB_TOKEN`           |
| `github.apiUrl`   | `https://api.github.com` |

The token needs **Issues: read and write** on the repository (a fine-grained token, or `GITHUB_TOKEN` in a workflow with `permissions: issues: write`). Labels that don't exist yet are created by GitHub. GitHub silently drops labels when the token can't triage the repository; Clear A11Y then warns that the issue lacks the `clear-a11y` label, because without it the next run can't find the issue. Assignees are GitHub logins. For GitHub Enterprise Server, set `apiUrl` to `https://<host>/api/v3`.

### Jira Cloud

| Setting             | Default                              |
| ------------------- | ------------------------------------ |
| `jira.baseUrl`      | none: `https://<site>.atlassian.net` |
| `jira.project`      | none: a project key                  |
| `jira.issueType`    | `Bug`                                |
| `jira.emailEnv`     | `JIRA_EMAIL`                         |
| `jira.tokenEnv`     | `JIRA_API_TOKEN`                     |
| `jira.doneCategory` | `done`                               |

Create an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) for the account. It needs permission to browse, create and transition issues and to add attachments and comments in the project. Assignees are Jira **account ids**, not names or emails. Uses REST API v3 (`/rest/api/3/search/jql`, `/issue`, `/issue/{key}/attachments`).

### Azure DevOps Boards

| Setting                    | Default                             |
| -------------------------- | ----------------------------------- |
| `azureDevOps.orgUrl`       | none: `https://dev.azure.com/<org>` |
| `azureDevOps.project`      | none                                |
| `azureDevOps.workItemType` | `Bug`                               |
| `azureDevOps.tokenEnv`     | `AZURE_DEVOPS_TOKEN`                |
| `azureDevOps.areaPath`     | none                                |
| `azureDevOps.closedState`  | `Closed`                            |

Create a personal access token with **Work Items: Read & write**. The body goes into **Repro Steps** for Bugs and **Description** for other types. Assignees are user emails or display names. Uses REST API 7.1.

### CSV

```sh
clear-a11y issues audit-1/report.json --tracker csv --create
```

Writes `clear-a11y-tickets.csv` (`tickets.csv.file`) with one row per ticket: key, status, title, tier, rule, WCAG, page, state, viewport, element, source, finding ids, labels, assignee, project, message, the full description as text, and the resolution. Running again updates rows by key instead of adding them, and `--close-resolved` sets `status` to `resolved`. Cells that start with `=`, `+`, `-` or `@` get a leading `'`, so page text can't run as a spreadsheet formula.

## Routing: project, labels and assignee

`routes` send findings to a project, an assignee or extra labels. A route matches by rule id or prefix (`rules`), page URL prefix (`urls`) and source path prefix (`files`); an empty list matches everything. Labels from every matching route are added; the first matching route that sets `assignee`, `project` or `areaPath` wins. `--project` overrides the default project for one run.

## In CI

A nightly job that files new findings and closes fixed ones. It builds Clear A11Y from its repository first:

```yaml
- uses: actions/checkout@v4
  with:
    repository: greenpioneersolutions/clear-a11y
    path: .clear-a11y-src
- run: |
    corepack enable
    pnpm install --frozen-lockfile
    pnpm exec playwright install --with-deps chromium
    pnpm nx run cli:build
  working-directory: .clear-a11y-src
- run: node .clear-a11y-src/apps/cli/dist/main.js retest previous/report.json --out current --format json,html
- run: node .clear-a11y-src/apps/cli/dist/main.js issues current/report.json -c clear-a11y.json --new-only --close-resolved --create
  env:
    JIRA_EMAIL: ${{ secrets.JIRA_EMAIL }}
    JIRA_API_TOKEN: ${{ secrets.JIRA_API_TOKEN }}
```

`issues` exits with code 1 when any create, update or close failed; the others still run, and the output lists each error.

## Safety

- **Dry run first.** Nothing is written without `--create`.
- **Credentials only from the environment**, from the variables the config names. They are never stored in the config, printed, or included in error messages.
- **Page and repo text is untrusted.** Every renderer escapes it for its format: in GitHub Markdown it can't mention people (`@name`), link issues (`#12`), add links or raw HTML; Azure DevOps HTML is fully escaped; Jira bodies are plain text nodes; CSV cells are guarded against formulas.
- **Screenshots are checked before upload.** A screenshot path must be relative, stay inside the report folder (symlinks included), name a PNG, JPEG, WebP or GIF file, and be at most 5 MB, so a crafted report can't make Clear A11Y upload another file from your machine.
- **Only the tracker you configured is contacted**, over https.

See [ADR 0022](adr/0022-ticket-export.md) for the design and the alternatives we considered. The full option list is in the [CLI reference](https://greenpioneersolutions.github.io/clear-a11y/reference/cli/) and the [configuration reference](https://greenpioneersolutions.github.io/clear-a11y/reference/configuration/).
