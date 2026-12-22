import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Finding, TicketsConfig } from '@clear-a11y/core';
import type { TicketDoc } from '../doc.js';
import { toPlainText } from '../render.js';
import type { PlannedTicket } from '../ticket.js';
import type { ExistingTicket, TrackerAdapter, TrackerDeps } from './types.js';

export const CSV_COLUMNS = [
  'key',
  'status',
  'title',
  'tier',
  'rule',
  'wcag',
  'page',
  'state',
  'viewport',
  'element',
  'source',
  'findings',
  'labels',
  'assignee',
  'project',
  'message',
  'description',
  'resolution',
] as const;
type Row = Record<(typeof CSV_COLUMNS)[number], string>;

/**
 * Guards a cell against spreadsheet formula injection: a value starting with `=`, `+`, `-`, `@`,
 * tab or carriage return gets a leading `'`, so a page's text can't run as a formula when the CSV
 * is opened in Excel, Sheets or LibreOffice.
 */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: readonly Row[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const row of rows)
    lines.push(CSV_COLUMNS.map((c) => quote(safeCell(row[c] ?? ''))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF or LF, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/** Distinct values in first-seen order, one per line. */
const distinct = (values: readonly string[]) => [...new Set(values)].join('\n');

const where = (f: Finding) => (f.page.url.startsWith('repo:') ? f.page.url.slice(5) : f.page.url);

/**
 * A CSV file for any tracker that can import one. Rows are keyed by the tracking key: an existing
 * file is read first and its rows kept, so running again never duplicates a row. The file is
 * written only by `finish()` (never in a dry run).
 */
export class CsvTracker implements TrackerAdapter {
  readonly tracker = 'csv' as const;
  readonly name = 'CSV file';
  readonly attaches = false;
  readonly defaultProject = '';
  readonly file: string;
  private rows?: Map<string, Row>;

  constructor(config: TicketsConfig['csv'], deps: TrackerDeps) {
    this.file = resolve(deps.cwd, config.file);
  }

  private async load(): Promise<Map<string, Row>> {
    if (this.rows) return this.rows;
    this.rows = new Map();
    if (!existsSync(this.file)) return this.rows;
    const [header, ...body] = parseCsv(await readFile(this.file, 'utf-8'));
    if (!header || header[0] !== 'key')
      throw new Error(
        `${this.file} is not a Clear A11Y tickets CSV (its first column is not "key").`,
      );
    for (const cells of body) {
      const row = Object.fromEntries(
        CSV_COLUMNS.map((c) => [c, cells[header.indexOf(c)] ?? '']),
      ) as Row;
      if (row.key) this.rows.set(row.key, row);
    }
    return this.rows;
  }

  async list(): Promise<ExistingTicket[]> {
    const rows = await this.load();
    return [...rows.values()].map((r) => ({
      key: r.key,
      id: r.key,
      open: r.status !== 'resolved',
      project: '',
    }));
  }

  render(ticket: PlannedTicket): string {
    return toPlainText(ticket.doc);
  }

  private row(ticket: PlannedTicket): Row {
    const f = ticket.findings[0] as Finding;
    return {
      key: ticket.key,
      status: 'open',
      title: ticket.title,
      tier: ticket.tier,
      rule: ticket.ruleId,
      wcag: f.wcag.join(' '),
      // Grouped tickets (by instance) can span pages, states and viewports: list each once.
      page: distinct(ticket.findings.map(where)),
      state: distinct(ticket.findings.map((x) => x.page.state)),
      viewport: distinct(ticket.findings.map((x) => x.page.viewport)),
      element: ticket.findings.map((x) => x.target.selector).join('\n'),
      source: f.source ? `${f.source.file}:${f.source.line}` : '',
      findings: ticket.findings.map((x) => x.id).join(' '),
      labels: ticket.labels.join(' '),
      assignee: ticket.assignee ?? '',
      project: ticket.project ?? '',
      message: f.message,
      description: toPlainText(ticket.doc),
      resolution: '',
    };
  }

  async create(ticket: PlannedTicket): Promise<ExistingTicket> {
    (await this.load()).set(ticket.key, this.row(ticket));
    return { key: ticket.key, id: ticket.key, open: true, project: '' };
  }

  async update(existing: ExistingTicket, ticket: PlannedTicket): Promise<void> {
    (await this.load()).set(existing.key, this.row(ticket));
  }

  async close(existing: ExistingTicket, comment: TicketDoc): Promise<void> {
    const row = (await this.load()).get(existing.key);
    if (row) {
      row.status = 'resolved';
      row.resolution = toPlainText(comment);
    }
  }

  async finish(): Promise<void> {
    const rows = await this.load();
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, toCsv([...rows.values()]));
  }
}
