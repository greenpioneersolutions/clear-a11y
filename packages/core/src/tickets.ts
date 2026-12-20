import { z } from 'zod';
import { TIERS, TierSchema } from './finding.js';

/**
 * Ticket export (ADR 0022): `clear-a11y issues` files findings in GitHub Issues, Jira Cloud,
 * Azure DevOps or a CSV file. This is the `tickets` section of the config file. Credentials are
 * never part of it: the config names the environment variables that hold them.
 */
export const TICKET_TRACKERS = ['github', 'jira', 'azure-devops', 'csv'] as const;
export const TicketTrackerSchema = z.enum(TICKET_TRACKERS);
export type TicketTracker = z.infer<typeof TicketTrackerSchema>;

/**
 * One ticket per finding, one per rule per page (page, state and viewport), or one per instance
 * key: the same problem in the same component, on every page it appears on (`instanceKey`, #177).
 */
export const TICKET_GROUPINGS = ['finding', 'rule-page', 'instance'] as const;
export const TicketGroupingSchema = z.enum(TICKET_GROUPINGS);
export type TicketGrouping = z.infer<typeof TicketGroupingSchema>;

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const envName = (fallback: string, description: string) =>
  z
    .string()
    .regex(ENV_NAME, 'must be an environment variable name')
    .default(fallback)
    .describe(description);

const httpsUrl = (what: string) =>
  z.string().refine((v) => /^https:\/\/[^\s/]+[^\s]*$/i.test(v), {
    message: `${what} must be an https URL`,
  });

export const TicketRouteSchema = z.object({
  rules: z
    .array(z.string())
    .default([])
    .describe(
      'Rule ids or prefixes this route applies to, for example `keyboard/` or `static/color-contrast`. Empty matches every rule.',
    ),
  urls: z
    .array(z.string())
    .default([])
    .describe('Page URL prefixes this route applies to. Empty matches every page.'),
  files: z
    .array(z.string())
    .default([])
    .describe(
      'Source path prefixes (repo findings) this route applies to, for example `src/checkout/`. Empty matches every file, and findings without a source location.',
    ),
  labels: z
    .array(z.string())
    .default([])
    .describe('Labels (Jira labels, Azure DevOps tags) added to matching tickets.'),
  assignee: z
    .string()
    .optional()
    .describe(
      'Who gets matching tickets: a GitHub login, a Jira account id or an Azure DevOps user (email or display name).',
    ),
  project: z
    .string()
    .optional()
    .describe(
      'Where matching tickets go instead of the tracker default: a GitHub `owner/repo`, a Jira project key or an Azure DevOps project.',
    ),
  areaPath: z.string().optional().describe('Azure DevOps area path for matching work items.'),
});
export type TicketRoute = z.infer<typeof TicketRouteSchema>;

export const TicketsConfigSchema = z
  .object({
    tracker: TicketTrackerSchema.default('csv').describe(
      'Where `clear-a11y issues` files tickets: `github`, `jira`, `azure-devops` or `csv`. Same as `--tracker`.',
    ),
    tiers: z
      .array(TierSchema)
      .min(1)
      .default(['violation', 'likely'])
      .describe(
        `Tiers that get a ticket (${TIERS.join(', ')}). \`needs-review\` items are questions for a person, so they are left out by default. Same as \`--tier\`.`,
      ),
    group: TicketGroupingSchema.default('finding').describe(
      'One ticket per finding (`finding`), one per rule per page, state and viewport (`rule-page`), or one per problem repeated across pages and components (`instance`: same rule and same component, listing every page, state and element it appears on). Same as `--group`.',
    ),
    labels: z
      .array(z.string())
      .default(['accessibility'])
      .describe(
        'Labels on every ticket (Jira labels, Azure DevOps tags). The `clear-a11y` label is always added: it is how existing tickets are found again.',
      ),
    assignee: z
      .string()
      .optional()
      .describe('Default assignee, when no route sets one. Same format as `routes[].assignee`.'),
    routes: z
      .array(TicketRouteSchema)
      .default([])
      .describe(
        'Send findings to a project, assignee or extra labels by rule, page or source file. Labels from every matching route are added; the first matching route that sets an assignee, project or area path wins.',
      ),
    existing: z
      .enum(['skip', 'update'])
      .default('skip')
      .describe(
        'What to do when a ticket for the finding already exists: leave it alone (`skip`) or rewrite its title and description (`update`). Same as `--update`.',
      ),
    maxTickets: z
      .number()
      .int()
      .positive()
      .default(50)
      .describe(
        'Most tickets created in one run, so a wrong filter cannot flood a tracker. The rest are listed as skipped. Same as `--max`.',
      ),
    github: z
      .object({
        repo: z
          .string()
          .regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/, 'must look like owner/repo')
          .optional()
          .describe('Repository for issues, as `owner/repo`.'),
        tokenEnv: envName(
          'GITHUB_TOKEN',
          'Environment variable with a GitHub token that can read and write issues. The token is never stored in the config file.',
        ),
        apiUrl: httpsUrl('github.apiUrl')
          .default('https://api.github.com')
          .describe(
            'GitHub REST API URL. Change it for GitHub Enterprise Server (`https://github.example.com/api/v3`).',
          ),
      })
      .prefault({})
      .describe('GitHub Issues.'),
    jira: z
      .object({
        baseUrl: httpsUrl('jira.baseUrl')
          .optional()
          .describe('Your Jira Cloud site, for example `https://acme.atlassian.net`.'),
        project: z.string().optional().describe('Project key for new issues, for example `A11Y`.'),
        issueType: z.string().default('Bug').describe('Issue type for new issues.'),
        emailEnv: envName('JIRA_EMAIL', 'Environment variable with the email of the Jira account.'),
        tokenEnv: envName(
          'JIRA_API_TOKEN',
          'Environment variable with a Jira API token for that account. Never stored in the config file.',
        ),
        doneCategory: z
          .string()
          .default('done')
          .describe(
            'Status category that `--close-resolved` moves issues to: the first transition into this category is used.',
          ),
      })
      .prefault({})
      .describe('Jira Cloud (REST API v3).'),
    azureDevOps: z
      .object({
        orgUrl: httpsUrl('azureDevOps.orgUrl')
          .optional()
          .describe('Your organization URL, for example `https://dev.azure.com/acme`.'),
        project: z.string().optional().describe('Project for new work items.'),
        workItemType: z.string().default('Bug').describe('Work item type for new work items.'),
        tokenEnv: envName(
          'AZURE_DEVOPS_TOKEN',
          'Environment variable with a personal access token (Work Items: read and write). Never stored in the config file.',
        ),
        areaPath: z.string().optional().describe('Default area path for new work items.'),
        closedState: z
          .string()
          .default('Closed')
          .describe(
            'State that `--close-resolved` sets. `Closed` fits the Agile and CMMI processes; use `Done` for Basic and Scrum.',
          ),
      })
      .prefault({})
      .describe('Azure DevOps Boards work items.'),
    csv: z
      .object({
        file: z
          .string()
          .default('clear-a11y-tickets.csv')
          .describe(
            'CSV file to write. Rows of an existing file are kept and updated by finding id, so re-running never duplicates a row.',
          ),
      })
      .prefault({})
      .describe('A CSV file for any other tracker (import it there).'),
  })
  .prefault({})
  .describe(
    'Filing findings as tickets with `clear-a11y issues`. Dry run by default; credentials come only from the environment variables named here. See Ticket export.',
  );
export type TicketsConfig = z.infer<typeof TicketsConfigSchema>;
export type TicketsConfigInput = z.input<typeof TicketsConfigSchema>;
