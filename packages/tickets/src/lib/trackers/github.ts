import type { TicketsConfig } from '@clear-a11y/core';
import type { TicketDoc } from '../doc.js';
import { HttpClient, readSecret, trimTrailingSlashes } from '../http.js';
import { toMarkdown } from '../render.js';
import { keyMarker, parseKeyMarker, TRACKING_LABEL, type PlannedTicket } from '../ticket.js';
import type { ExistingTicket, TrackerAdapter, TrackerDeps } from './types.js';

interface GitHubIssue {
  number: number;
  html_url: string;
  state: 'open' | 'closed';
  body?: string | null;
  pull_request?: unknown;
  labels?: (string | { name?: string })[];
}

const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

/**
 * GitHub Issues (REST API). Existing issues are found by the `clear-a11y` label and a hidden
 * `<!-- clear-a11y:key=… -->` marker in the body. The REST API can't upload attachments, so
 * screenshots are named, not attached.
 */
export class GitHubTracker implements TrackerAdapter {
  readonly tracker = 'github' as const;
  readonly name = 'GitHub Issues';
  readonly attaches = false;
  readonly defaultProject: string;
  private http?: HttpClient;

  constructor(
    private readonly config: TicketsConfig['github'],
    private readonly deps: TrackerDeps,
  ) {
    const repo = deps.project ?? config.repo;
    if (!repo)
      throw new Error(
        'Set tickets.github.repo (owner/repo) in the config, or pass --project owner/repo.',
      );
    if (!REPO.test(repo)) throw new Error(`"${repo}" is not a GitHub repository like owner/repo.`);
    this.defaultProject = repo;
  }

  private client(): HttpClient {
    if (this.http) return this.http;
    const token = readSecret(
      this.deps.env,
      this.config.tokenEnv,
      'a GitHub token with access to issues',
    );
    this.http = new HttpClient({
      tracker: 'GitHub',
      fetch: this.deps.fetch,
      ...(this.deps.sleep ? { sleep: this.deps.sleep } : {}),
      secrets: [token],
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'clear-a11y',
      },
    });
    return this.http;
  }

  private url(project: string, path: string): string {
    if (!REPO.test(project))
      throw new Error(`"${project}" is not a GitHub repository like owner/repo.`);
    return `${trimTrailingSlashes(this.config.apiUrl)}/repos/${project}${path}`;
  }

  async list(project: string): Promise<ExistingTicket[]> {
    const out: ExistingTicket[] = [];
    for (let page = 1; page <= 50; page++) {
      const issues = await this.client().request<GitHubIssue[]>(
        'GET',
        this.url(project, `/issues?labels=${TRACKING_LABEL}&state=all&per_page=100&page=${page}`),
      );
      for (const issue of issues) {
        const key = issue.pull_request ? undefined : parseKeyMarker(issue.body);
        if (key)
          out.push({
            key,
            id: `#${issue.number}`,
            url: issue.html_url,
            open: issue.state === 'open',
            project,
          });
      }
      if (issues.length < 100) break;
    }
    return out;
  }

  render(ticket: PlannedTicket): string {
    return toMarkdown(ticket.doc, keyMarker(ticket.key));
  }

  async create(ticket: PlannedTicket, project: string): Promise<ExistingTicket> {
    const issue = await this.client().request<GitHubIssue>('POST', this.url(project, '/issues'), {
      json: {
        title: ticket.title,
        body: this.render(ticket),
        labels: ticket.labels,
        ...(ticket.assignee ? { assignees: [ticket.assignee] } : {}),
      },
    });
    // GitHub silently drops labels when the token can't triage the repo. Without the tracking label
    // the issue can't be found again, so say so instead of filing a duplicate next time.
    const labels = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
    const dropped = issue.labels !== undefined && !labels.includes(TRACKING_LABEL);
    return {
      key: ticket.key,
      id: `#${issue.number}`,
      url: issue.html_url,
      open: true,
      project,
      ...(dropped
        ? {
            note: `GitHub dropped the "${TRACKING_LABEL}" label (the token needs triage or write access), so this issue won't be found again and the next run would file it twice. Add the label by hand.`,
          }
        : {}),
    };
  }

  async update(existing: ExistingTicket, ticket: PlannedTicket): Promise<void> {
    await this.client().request(
      'PATCH',
      this.url(existing.project, `/issues/${numberOf(existing)}`),
      {
        json: { title: ticket.title, body: this.render(ticket) },
      },
    );
  }

  async close(existing: ExistingTicket, comment: TicketDoc): Promise<void> {
    const n = numberOf(existing);
    await this.client().request('POST', this.url(existing.project, `/issues/${n}/comments`), {
      json: { body: toMarkdown(comment) },
    });
    await this.client().request('PATCH', this.url(existing.project, `/issues/${n}`), {
      json: { state: 'closed', state_reason: 'completed' },
    });
  }
}

const numberOf = (t: ExistingTicket) => Number(t.id.replace(/^#/, ''));
