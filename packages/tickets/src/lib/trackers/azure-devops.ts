import type { TicketsConfig } from '@clear-a11y/core';
import type { Attachment } from '../attachments.js';
import type { TicketDoc } from '../doc.js';
import { HttpClient, readSecret, trimTrailingSlashes } from '../http.js';
import { toHtml } from '../render.js';
import { keyLabel, parseKeyLabel, TRACKING_LABEL, type PlannedTicket } from '../ticket.js';
import type { ExistingTicket, TrackerAdapter, TrackerDeps } from './types.js';

const API = 'api-version=7.1';
const COMMENTS_API = 'api-version=7.1-preview.4';
/** States that count as closed in the Agile, Scrum, CMMI and Basic processes. */
const CLOSED_STATES = new Set(['closed', 'done', 'removed', 'resolved']);

interface WiqlResult {
  workItems?: { id: number }[];
}
interface WorkItem {
  id: number;
  fields?: Record<string, unknown>;
  _links?: { html?: { href?: string } };
}
type PatchOp = { op: 'add'; path: string; value: unknown };

/** Work item ids are numbers; anything else never reaches a URL. */
function workItemId(t: ExistingTicket): string {
  if (!/^\d+$/.test(t.id)) throw new Error(`"${t.id}" is not an Azure DevOps work item id.`);
  return t.id;
}

/** WIQL string literal. */
const wiqlString = (value: string) => `'${value.replace(/'/g, "''")}'`;

/**
 * Azure DevOps Boards (REST API 7.1). Existing work items are found with WIQL by the `clear-a11y`
 * tag; the tracking key is a `clear-a11y-id-<key>` tag. Bodies are HTML (Repro Steps for Bugs,
 * Description otherwise); screenshots are uploaded and linked as attachments.
 */
export class AzureDevOpsTracker implements TrackerAdapter {
  readonly tracker = 'azure-devops' as const;
  readonly name = 'Azure DevOps';
  readonly attaches = true;
  readonly defaultProject: string;
  private readonly orgUrl: string;
  private http?: HttpClient;

  constructor(
    private readonly config: TicketsConfig['azureDevOps'],
    private readonly deps: TrackerDeps,
  ) {
    if (!config.orgUrl)
      throw new Error(
        'Set tickets.azureDevOps.orgUrl (for example https://dev.azure.com/acme) in the config.',
      );
    const project = deps.project ?? config.project;
    if (!project)
      throw new Error('Set tickets.azureDevOps.project in the config, or pass --project.');
    this.orgUrl = trimTrailingSlashes(config.orgUrl);
    this.defaultProject = project;
  }

  /** Bugs show Repro Steps in the work item form; other types show Description. */
  private get bodyField(): string {
    return this.config.workItemType.toLowerCase() === 'bug'
      ? 'Microsoft.VSTS.TCM.ReproSteps'
      : 'System.Description';
  }

  private client(): HttpClient {
    if (this.http) return this.http;
    const token = readSecret(
      this.deps.env,
      this.config.tokenEnv,
      'an Azure DevOps personal access token',
    );
    this.http = new HttpClient({
      tracker: 'Azure DevOps',
      fetch: this.deps.fetch,
      ...(this.deps.sleep ? { sleep: this.deps.sleep } : {}),
      secrets: [token],
      headers: {
        Authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}`,
        Accept: 'application/json',
      },
    });
    return this.http;
  }

  private api(project: string, path: string, version = API): string {
    return `${this.orgUrl}/${encodeURIComponent(project)}/_apis${path}${path.includes('?') ? '&' : '?'}${version}`;
  }

  async list(project: string): Promise<ExistingTicket[]> {
    const wiql = await this.client().request<WiqlResult>('POST', this.api(project, '/wit/wiql'), {
      json: {
        query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = ${wiqlString(project)} AND [System.Tags] CONTAINS ${wiqlString(TRACKING_LABEL)}`,
      },
    });
    const ids = (wiql.workItems ?? []).map((w) => w.id);
    const out: ExistingTicket[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const batch = await this.client().request<{ value: WorkItem[] }>(
        'POST',
        this.api(project, '/wit/workitemsbatch'),
        {
          json: {
            ids: ids.slice(i, i + 200),
            fields: ['System.Id', 'System.Tags', 'System.State'],
          },
        },
      );
      for (const item of batch.value ?? []) {
        const tags = String(item.fields?.['System.Tags'] ?? '')
          .split(';')
          .map((t) => t.trim());
        const key = parseKeyLabel(tags);
        if (!key) continue;
        const state = String(item.fields?.['System.State'] ?? '').toLowerCase();
        out.push({
          key,
          id: String(item.id),
          url: `${this.orgUrl}/${encodeURIComponent(project)}/_workitems/edit/${item.id}`,
          open: !CLOSED_STATES.has(state) && state !== this.config.closedState.toLowerCase(),
          project,
        });
      }
    }
    return out;
  }

  render(ticket: PlannedTicket): string {
    return toHtml(ticket.doc);
  }

  async create(
    ticket: PlannedTicket,
    project: string,
    attachments: Attachment[],
  ): Promise<ExistingTicket> {
    const relations: PatchOp[] = [];
    for (const a of attachments) {
      const uploaded = await this.client().request<{ url: string }>(
        'POST',
        this.api(project, `/wit/attachments?fileName=${encodeURIComponent(a.fileName)}`),
        { body: a.data, contentType: 'application/octet-stream' },
      );
      relations.push({
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'AttachedFile',
          url: uploaded.url,
          attributes: { comment: 'Clear A11Y screenshot' },
        },
      });
    }
    const areaPath = ticket.areaPath ?? this.config.areaPath;
    const ops: PatchOp[] = [
      { op: 'add', path: '/fields/System.Title', value: ticket.title },
      { op: 'add', path: `/fields/${this.bodyField}`, value: toHtml(ticket.doc) },
      {
        op: 'add',
        path: '/fields/System.Tags',
        value: [...ticket.labels, keyLabel(ticket.key)].join('; '),
      },
      ...(ticket.assignee
        ? [{ op: 'add' as const, path: '/fields/System.AssignedTo', value: ticket.assignee }]
        : []),
      ...(areaPath
        ? [{ op: 'add' as const, path: '/fields/System.AreaPath', value: areaPath }]
        : []),
      ...relations,
    ];
    const item = await this.client().request<WorkItem>(
      'POST',
      this.api(project, `/wit/workitems/$${encodeURIComponent(this.config.workItemType)}`),
      { json: ops, contentType: 'application/json-patch+json' },
    );
    return {
      key: ticket.key,
      id: String(item.id),
      url:
        item._links?.html?.href ??
        `${this.orgUrl}/${encodeURIComponent(project)}/_workitems/edit/${item.id}`,
      open: true,
      project,
    };
  }

  async update(existing: ExistingTicket, ticket: PlannedTicket): Promise<void> {
    await this.client().request(
      'PATCH',
      this.api(existing.project, `/wit/workitems/${workItemId(existing)}`),
      {
        json: [
          { op: 'add', path: '/fields/System.Title', value: ticket.title },
          { op: 'add', path: `/fields/${this.bodyField}`, value: toHtml(ticket.doc) },
        ],
        contentType: 'application/json-patch+json',
      },
    );
  }

  async close(existing: ExistingTicket, comment: TicketDoc): Promise<void> {
    await this.client().request(
      'POST',
      this.api(existing.project, `/wit/workItems/${workItemId(existing)}/comments`, COMMENTS_API),
      { json: { text: toHtml(comment) } },
    );
    await this.client().request(
      'PATCH',
      this.api(existing.project, `/wit/workitems/${workItemId(existing)}`),
      {
        json: [{ op: 'add', path: '/fields/System.State', value: this.config.closedState }],
        contentType: 'application/json-patch+json',
      },
    );
  }
}
