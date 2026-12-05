import type { TicketsConfig } from '@clear-a11y/core';
import type { Attachment } from '../attachments.js';
import type { TicketDoc } from '../doc.js';
import { HttpClient, readSecret, TrackerError, trimTrailingSlashes } from '../http.js';
import { toAdf } from '../render.js';
import { keyLabel, parseKeyLabel, TRACKING_LABEL, type PlannedTicket } from '../ticket.js';
import type { ExistingTicket, TrackerAdapter, TrackerDeps } from './types.js';

interface JiraSearch {
  issues: {
    key: string;
    fields: { labels?: string[]; status?: { statusCategory?: { key?: string } } };
  }[];
  nextPageToken?: string;
  isLast?: boolean;
}

interface JiraTransitions {
  transitions: { id: string; name: string; to?: { statusCategory?: { key?: string } } }[];
}

/** JQL string literal. */
const jqlString = (value: string) => `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;

/**
 * Jira Cloud (REST API v3). Existing issues are found with JQL by the `clear-a11y` label; the
 * tracking key is a `clear-a11y-id-<key>` label. Bodies are Atlassian Document Format;
 * screenshots are uploaded as attachments.
 */
export class JiraTracker implements TrackerAdapter {
  readonly tracker = 'jira' as const;
  readonly name = 'Jira';
  readonly attaches = true;
  readonly defaultProject: string;
  private readonly baseUrl: string;
  private http?: HttpClient;

  constructor(
    private readonly config: TicketsConfig['jira'],
    private readonly deps: TrackerDeps,
  ) {
    if (!config.baseUrl)
      throw new Error(
        'Set tickets.jira.baseUrl (for example https://acme.atlassian.net) in the config.',
      );
    const project = deps.project ?? config.project;
    if (!project)
      throw new Error('Set tickets.jira.project (a project key) in the config, or pass --project.');
    this.baseUrl = trimTrailingSlashes(config.baseUrl);
    this.defaultProject = project;
  }

  private client(): HttpClient {
    if (this.http) return this.http;
    const email = readSecret(this.deps.env, this.config.emailEnv, 'the email of your Jira account');
    const token = readSecret(this.deps.env, this.config.tokenEnv, 'a Jira API token');
    this.http = new HttpClient({
      tracker: 'Jira',
      fetch: this.deps.fetch,
      ...(this.deps.sleep ? { sleep: this.deps.sleep } : {}),
      secrets: [token, `${email}:${token}`],
      headers: {
        Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
        Accept: 'application/json',
      },
    });
    return this.http;
  }

  private api(path: string): string {
    return `${this.baseUrl}/rest/api/3${path}`;
  }

  async list(project: string): Promise<ExistingTicket[]> {
    const out: ExistingTicket[] = [];
    let nextPageToken: string | undefined;
    for (let page = 0; page < 100; page++) {
      const res = await this.client().request<JiraSearch>('POST', this.api('/search/jql'), {
        json: {
          jql: `project = ${jqlString(project)} AND labels = ${jqlString(TRACKING_LABEL)}`,
          fields: ['labels', 'status'],
          maxResults: 100,
          ...(nextPageToken ? { nextPageToken } : {}),
        },
      });
      for (const issue of res.issues ?? []) {
        const key = parseKeyLabel(issue.fields.labels ?? []);
        if (key)
          out.push({
            key,
            id: issue.key,
            url: `${this.baseUrl}/browse/${issue.key}`,
            open: issue.fields.status?.statusCategory?.key !== 'done',
            project,
          });
      }
      nextPageToken = res.nextPageToken;
      if (res.isLast !== false || !nextPageToken) break;
    }
    return out;
  }

  render(ticket: PlannedTicket): string {
    return JSON.stringify(toAdf(ticket.doc), null, 2);
  }

  async create(
    ticket: PlannedTicket,
    project: string,
    attachments: Attachment[],
  ): Promise<ExistingTicket> {
    const created = await this.client().request<{ key: string }>('POST', this.api('/issue'), {
      json: {
        fields: {
          project: { key: project },
          issuetype: { name: this.config.issueType },
          summary: ticket.title,
          description: toAdf(ticket.doc),
          labels: [...ticket.labels, keyLabel(ticket.key)],
          ...(ticket.assignee ? { assignee: { accountId: ticket.assignee } } : {}),
        },
      },
    });
    for (const a of attachments) {
      const form = new FormData();
      form.append('file', new Blob([a.data], { type: a.contentType }), a.fileName);
      await this.client().request(
        'POST',
        this.api(`/issue/${encodeURIComponent(created.key)}/attachments`),
        {
          body: form,
          headers: { 'X-Atlassian-Token': 'no-check' },
        },
      );
    }
    return {
      key: ticket.key,
      id: created.key,
      url: `${this.baseUrl}/browse/${created.key}`,
      open: true,
      project,
    };
  }

  async update(existing: ExistingTicket, ticket: PlannedTicket): Promise<void> {
    await this.client().request('PUT', this.api(`/issue/${encodeURIComponent(existing.id)}`), {
      json: { fields: { summary: ticket.title, description: toAdf(ticket.doc) } },
    });
  }

  async close(existing: ExistingTicket, comment: TicketDoc): Promise<void> {
    const issue = encodeURIComponent(existing.id);
    await this.client().request('POST', this.api(`/issue/${issue}/comment`), {
      json: { body: toAdf(comment) },
    });
    const { transitions } = await this.client().request<JiraTransitions>(
      'GET',
      this.api(`/issue/${issue}/transitions`),
    );
    const done = transitions.find((t) => t.to?.statusCategory?.key === this.config.doneCategory);
    if (!done)
      throw new TrackerError(
        `Jira: ${existing.id} has no transition into the "${this.config.doneCategory}" status category (available: ${transitions.map((t) => t.name).join(', ') || 'none'}). The comment was added; close it by hand.`,
      );
    await this.client().request('POST', this.api(`/issue/${issue}/transitions`), {
      json: { transition: { id: done.id } },
    });
  }
}
