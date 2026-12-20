import { TICKET_GROUPINGS, type TicketsConfig, type TicketTracker } from '@clear-a11y/core';
import { loadAttachment, type Attachment } from './attachments.js';
import { code, text, type TicketDoc } from './doc.js';
import { MissingCredentialError } from './http.js';
import type { ResolvedFinding, TicketInput } from './input.js';
import { routeFor, ticketKey, type PlannedTicket } from './ticket.js';
import type { ExistingTicket, TrackerAdapter } from './trackers/types.js';

export type TicketActionKind = 'create' | 'update' | 'skip' | 'close';

export interface TicketAction {
  kind: TicketActionKind;
  key: string;
  /** Tracker project the action applies to ('' for CSV). */
  project: string;
  /** The ticket Clear A11Y wants (create, update, skip). */
  ticket?: PlannedTicket;
  /** The matching ticket in the tracker (update, skip, close). */
  existing?: ExistingTicket;
  /** Why, in one sentence. */
  reason: string;
  /** For close: the comment added before closing. */
  comment?: TicketDoc;
  /** Set after `applyPlan`: the ticket created or changed. */
  result?: ExistingTicket;
  /** Set after `applyPlan` when this action failed. */
  error?: string;
  /** Screenshots that could not be attached, and why. */
  notes?: string[];
}

export interface TicketPlan {
  tracker: TicketTracker;
  trackerName: string;
  inputKind: TicketInput['kind'];
  /** Findings in the input, and how many passed the tier filter into tickets. */
  findings: number;
  selected: number;
  /** False when existing tickets could not be read (no credentials in a dry run). */
  existingChecked: boolean;
  existingNote?: string;
  existingCount: number;
  actions: TicketAction[];
}

export interface PlanOptions {
  input: TicketInput;
  tickets: PlannedTicket[];
  adapter: TrackerAdapter;
  config: TicketsConfig;
  /** Comment on and close tickets whose findings a retest or diff marks resolved. */
  closeResolved?: boolean;
  /** `--create`: credentials are required, so a missing one is an error, not a note. */
  write?: boolean;
}

export const countActions = (
  actions: readonly TicketAction[],
): Record<TicketActionKind, number> => {
  const counts: Record<TicketActionKind, number> = { create: 0, update: 0, skip: 0, close: 0 };
  for (const a of actions) counts[a.kind]++;
  return counts;
};

function closeComment(r: ResolvedFinding, input: TicketInput): TicketDoc {
  const how =
    r.status === 'fixed'
      ? 'a run diff marks this finding fixed: the newer scan checked the same page, state and viewport and the issue is gone'
      : `a retest marks this finding ${r.status}`;
  return {
    blocks: [
      {
        type: 'paragraph',
        content: [
          text(`Clear A11Y: ${how} (run finished ${input.finishedAt}). `),
          ...(r.note ? [text(r.note), text(' ')] : []),
          text('Closed by '),
          code('clear-a11y issues --close-resolved'),
          text('. Reopen this ticket if the barrier is still there.'),
        ],
      },
    ],
  };
}

/**
 * Compares the tickets Clear A11Y wants with the tracker and decides what to do. Reads only: it
 * never creates, changes or closes anything. A ticket that exists (open or closed) is never filed
 * again; closed ones are left closed, since a person decided that.
 */
export async function planTickets(options: PlanOptions): Promise<TicketPlan> {
  const { input, tickets, adapter, config } = options;
  const projectOf = (t: { project?: string }) => t.project ?? adapter.defaultProject;
  const resolvedProjects = options.closeResolved
    ? input.resolved.map((r) => routeFor(r.finding, config).project ?? adapter.defaultProject)
    : [];
  const projects = [...new Set([...tickets.map(projectOf), ...resolvedProjects])];

  const existing = new Map<string, ExistingTicket>();
  let existingChecked = true;
  let existingNote: string | undefined;
  try {
    for (const project of projects)
      for (const t of await adapter.list(project)) {
        const id = `${project}\n${t.key}`;
        // Prefer an open ticket when the same key appears twice.
        if (!existing.has(id) || t.open) existing.set(id, t);
      }
  } catch (err) {
    if (!(err instanceof MissingCredentialError) || options.write) throw err;
    existingChecked = false;
    existingNote = `${err.message} Without it, existing tickets were not checked, so this dry run may list tickets that already exist.`;
  }

  const actions: TicketAction[] = [];
  let creates = 0;
  for (const ticket of tickets) {
    const project = projectOf(ticket);
    const found = existing.get(`${project}\n${ticket.key}`);
    if (found?.open && config.existing === 'update')
      actions.push({
        kind: 'update',
        key: ticket.key,
        project,
        ticket,
        existing: found,
        reason: `refresh ${found.id}`,
      });
    else if (found)
      actions.push({
        kind: 'skip',
        key: ticket.key,
        project,
        ticket,
        existing: found,
        reason: found.open
          ? `already tracked as ${found.id}`
          : `matches closed ticket ${found.id}; reopen it by hand if the barrier is back`,
      });
    else if (creates >= config.maxTickets)
      actions.push({
        kind: 'skip',
        key: ticket.key,
        project,
        ticket,
        reason: `over the limit of ${config.maxTickets} new tickets per run (tickets.maxTickets, --max)`,
      });
    else {
      creates++;
      actions.push({ kind: 'create', key: ticket.key, project, ticket, reason: 'new' });
    }
  }

  if (options.closeResolved) {
    const stillOpen = new Set<string>();
    // Findings still present, and earlier ones the input could not check, keep their tickets open.
    for (const f of [...input.current, ...input.unsettled])
      for (const g of TICKET_GROUPINGS) stillOpen.add(ticketKey(f, g));
    const closing = new Set<string>();
    for (const r of input.resolved) {
      const project = routeFor(r.finding, config).project ?? adapter.defaultProject;
      // A ticket may have been filed under any grouping (per finding, per rule and page, or per
      // instance key): check every key. An instance ticket stays open while any instance remains.
      for (const key of TICKET_GROUPINGS.map((g) => ticketKey(r.finding, g))) {
        const found = existing.get(`${project}\n${key}`);
        if (!found?.open || stillOpen.has(key) || closing.has(`${project}\n${key}`)) continue;
        closing.add(`${project}\n${key}`);
        actions.push({
          kind: 'close',
          key,
          project,
          existing: found,
          reason: r.status === 'fixed' ? 'fixed in the run diff' : `retest: ${r.status}`,
          comment: closeComment(r, input),
        });
      }
    }
  }

  return {
    tracker: adapter.tracker,
    trackerName: adapter.name,
    inputKind: input.kind,
    findings: input.findings.length,
    selected: tickets.reduce((n, t) => n + t.findings.length, 0),
    existingChecked,
    ...(existingNote ? { existingNote } : {}),
    existingCount: existing.size,
    actions,
  };
}

/**
 * Carries out a plan: creates, updates and closes tickets. One failed action doesn't stop the
 * rest; its error is recorded on the action. Screenshots are uploaded only by trackers that accept
 * attachments, and only after `loadAttachment` checked them.
 */
export async function applyPlan(
  plan: TicketPlan,
  adapter: TrackerAdapter,
  options: { reportDir?: string },
): Promise<TicketPlan> {
  for (const action of plan.actions) {
    try {
      if (action.kind === 'create' && action.ticket) {
        const attachments: Attachment[] = [];
        const notes: string[] = [];
        if (adapter.attaches)
          for (const ref of action.ticket.attachments) {
            const loaded = await loadAttachment(ref, options.reportDir);
            if (typeof loaded === 'string')
              notes.push(`Screenshot of ${ref.findingId} not attached: ${loaded}.`);
            else attachments.push(loaded);
          }
        action.result = await adapter.create(action.ticket, action.project, attachments);
        if (action.result.note) notes.push(action.result.note);
        if (notes.length) action.notes = notes;
      } else if (action.kind === 'update' && action.ticket && action.existing) {
        await adapter.update(action.existing, action.ticket);
        action.result = action.existing;
      } else if (action.kind === 'close' && action.existing && action.comment) {
        await adapter.close(action.existing, action.comment);
        action.result = { ...action.existing, open: false };
      }
    } catch (err) {
      action.error = err instanceof Error ? err.message : String(err);
    }
  }
  await adapter.finish?.();
  return plan;
}
