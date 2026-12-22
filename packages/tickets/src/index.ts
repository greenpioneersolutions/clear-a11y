export {
  clip,
  code,
  codeSpansOnly,
  isWebUrl,
  link,
  markdownToBlocks,
  parseInline,
  plain,
  strong,
  text,
  type Block,
  type Inline,
  type TicketDoc,
} from './lib/doc.js';
export {
  codeSpan,
  escapeHtml,
  escapeMarkdown,
  toAdf,
  toHtml,
  toMarkdown,
  toPlainText,
  type AdfDoc,
  type AdfNode,
} from './lib/render.js';
export {
  parseTicketInput,
  type ParseInputOptions,
  type ResolvedFinding,
  type TicketInput,
  type TicketInputKind,
} from './lib/input.js';
export {
  isConfirmed,
  isLogged,
  isRejected,
  verdictOf,
  withLoggedIssues,
  type ReviewEffect,
  type TicketReview,
  type TicketVerdict,
} from './lib/review.js';
export {
  buildTickets,
  findingDoc,
  groupDoc,
  instanceDoc,
  KEY_LABEL_PREFIX,
  keyLabel,
  keyMarker,
  MAX_FINDINGS_PER_TICKET,
  MAX_INSTANCES_PER_TICKET,
  parseKeyLabel,
  parseKeyMarker,
  placeOf,
  routeFor,
  selectFindings,
  ticketKey,
  ticketTitle,
  TRACKING_LABEL,
  type AttachmentRef,
  type BuildOptions,
  type DocOptions,
  type PlannedTicket,
} from './lib/ticket.js';
export { loadAttachment, MAX_ATTACHMENT_BYTES, type Attachment } from './lib/attachments.js';
export {
  HttpClient,
  MissingCredentialError,
  readSecret,
  redact,
  TrackerError,
  type FetchLike,
} from './lib/http.js';
export {
  applyPlan,
  countActions,
  planTickets,
  type PlanOptions,
  type TicketAction,
  type TicketActionKind,
  type TicketPlan,
} from './lib/sync.js';
export type { ExistingTicket, TrackerAdapter, TrackerDeps } from './lib/trackers/types.js';
export { GitHubTracker } from './lib/trackers/github.js';
export { JiraTracker } from './lib/trackers/jira.js';
export { AzureDevOpsTracker } from './lib/trackers/azure-devops.js';
export { CsvTracker, CSV_COLUMNS, parseCsv, safeCell, toCsv } from './lib/trackers/csv.js';
export {
  createTracker,
  exportTickets,
  planToText,
  shareablePath,
  type ExportTicketsOptions,
  type ExportTicketsResult,
} from './lib/export.js';
