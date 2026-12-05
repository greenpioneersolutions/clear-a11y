import type { TicketTracker } from '@clear-a11y/core';
import type { Attachment } from '../attachments.js';
import type { TicketDoc } from '../doc.js';
import type { FetchLike } from '../http.js';
import type { PlannedTicket } from '../ticket.js';

/** A ticket that already exists in the tracker and carries a Clear A11Y tracking key. */
export interface ExistingTicket {
  key: string;
  /** How people refer to it: `#12`, `A11Y-34`, `4711`. */
  id: string;
  url?: string;
  open: boolean;
  project: string;
  /** Something the person should know about this ticket (set by `create`). */
  note?: string;
}

export interface TrackerAdapter {
  readonly tracker: TicketTracker;
  /** Display name, e.g. "GitHub Issues". */
  readonly name: string;
  /** True when screenshots are uploaded as attachments (Jira, Azure DevOps). */
  readonly attaches: boolean;
  /** Project used when a ticket's route sets none. */
  readonly defaultProject: string;
  /** Tickets in `project` that carry a Clear A11Y tracking key (open and closed). Reads only. */
  list(project: string): Promise<ExistingTicket[]>;
  create(
    ticket: PlannedTicket,
    project: string,
    attachments: Attachment[],
  ): Promise<ExistingTicket>;
  /** Rewrites title and description. */
  update(existing: ExistingTicket, ticket: PlannedTicket): Promise<void>;
  /** Comments on the ticket, then closes it. */
  close(existing: ExistingTicket, comment: TicketDoc): Promise<void>;
  /** The description as the tracker receives it (Markdown, HTML, ADF JSON or text), for previews. */
  render(ticket: PlannedTicket): string;
  /** Writes buffered output (the CSV file). */
  finish?(): Promise<void>;
}

export interface TrackerDeps {
  env: NodeJS.ProcessEnv;
  fetch: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  /** Base folder for relative paths (the CSV file). */
  cwd: string;
  /** Overrides the configured project (`--project`). */
  project?: string;
}
