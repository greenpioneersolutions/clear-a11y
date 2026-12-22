# @clear-a11y/tickets

File [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) findings as tickets in **GitHub Issues**, **Jira Cloud**, **Azure DevOps Boards** or a **CSV file**, with the evidence, fix guidance, source location and the retest command. Existing tickets are found by a tracking key, so a finding is never filed twice, and tickets whose findings a retest or run diff marks fixed can be closed.

Most people use it through the CLI: `clear-a11y issues <report.json>` (a dry run unless you pass `--create`). See the [ticket export guide](https://greenpioneersolutions.github.io/clear-a11y/guides/tickets/).

## Install

```sh
npm install @clear-a11y/tickets
```

## Example

```ts
import { readFile } from 'node:fs/promises';
import { exportTickets, planToText } from '@clear-a11y/tickets';

const result = await exportTickets({
  json: await readFile('audit-1/report.json', 'utf-8'),
  inputPath: 'audit-1/report.json',
  config: { tracker: 'github', github: { repo: 'acme/shop' } },
  create: false, // dry run: only reads the tracker (and only when GITHUB_TOKEN is set)
});
console.log(planToText(result));
```

- `parseTicketInput` reads a report, a retest result or a diff from `clear-a11y diff --json`.
- `buildTickets` filters by tier, groups (one ticket per finding, per rule per page, or per instance key: the same problem on every page it appears on), routes labels, assignee and project, and builds each body once as a small document model.
- `toMarkdown`, `toAdf`, `toHtml` and `toPlainText` render it for GitHub, Jira, Azure DevOps and CSV. Page text is escaped for each format.
- `planTickets` compares the tickets with the tracker (reads only); `applyPlan` creates, updates and closes.
- Review verdicts: pass `review` (a `TicketReview`: a session id and verdicts by finding id, as `decidedVerdicts` in `@clear-a11y/review` returns) to `exportTickets`, `buildTickets` and `planTickets`. Findings a reviewer rejected are not filed (and, with `closeResolved`, their open tickets are closed); confirmed ones say so in the ticket, including "confirmed for all N instances" from a group decision; a confirmed `needs-review` finding is filed whatever the tiers. Issues the tester logged go in `review.logged` (as `loggedIssues` in `@clear-a11y/review` returns them): `exportTickets` files them with the findings (`withLoggedIssues`), tracked by their own key so they are never filed twice, with a line saying a tester logged them. This package doesn't read review sessions itself.
- Credentials are read only from the environment variables named in the config and are removed from every error message. Pass your own `fetch` to test without a network.

Apache-2.0.
