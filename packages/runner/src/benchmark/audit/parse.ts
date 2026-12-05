import { posix } from 'node:path';
import { getSuccessCriterion } from '@clear-a11y/core';

/**
 * One issue from a sanitized human audit. The import format is deliberately small:
 * the page (a URL or a saved HTML file), the WCAG success criteria, a description, and
 * optionally a CSS selector and a severity.
 */
export interface AuditIssue {
  /** From the file's `id` column, or `row-<n>` (the 1-based data row). */
  id: string;
  /** An http(s) URL, or a saved HTML file path relative to the audit file. */
  page: string;
  /** At least one WCAG 2.2 success criterion, e.g. ["1.4.3"]. The first is the primary one. */
  wcag: string[];
  description: string;
  selector?: string;
  severity?: string;
}

export type AuditFormat = 'csv' | 'json';

export class AuditParseError extends Error {
  constructor(readonly problems: string[]) {
    super(`The audit file has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    this.name = 'AuditParseError';
  }
}

/** `csv` for .csv files, `json` for .json files. */
export function auditFormatOf(path: string): AuditFormat {
  const lower = path.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.json')) return 'json';
  throw new Error(`Audit files must be .csv or .json, got "${posix.basename(path)}"`);
}

/** RFC 4180 CSV: quoted fields, "" escapes, CRLF or LF line ends. Returns rows of cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw new AuditParseError(['a quoted CSV field is never closed']);
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const SC = /\b(\d)\.(\d{1,2})\.(\d{1,2})\b/g;

/** "1.4.3", "WCAG 1.4.3; 1.4.11", "SC 2.4.7 Focus Visible" -> ["1.4.3", "1.4.11"]. */
export function parseScList(value: string): string[] {
  return [...new Set([...value.matchAll(SC)].map((m) => `${m[1]}.${m[2]}.${m[3]}`))];
}

const COLUMNS: Record<string, keyof AuditIssue | 'wcag'> = {
  id: 'id',
  page: 'page',
  url: 'page',
  file: 'page',
  sc: 'wcag',
  wcag: 'wcag',
  criterion: 'wcag',
  'success criterion': 'wcag',
  description: 'description',
  issue: 'description',
  selector: 'selector',
  severity: 'severity',
};

type Raw = Partial<Record<keyof AuditIssue, unknown>> & { wcag?: unknown };

function rowsFromCsv(text: string, problems: string[]): Raw[] {
  const [header, ...data] = parseCsv(text);
  if (!header) {
    problems.push('the CSV file is empty');
    return [];
  }
  const keys = header.map((h) => COLUMNS[h.trim().toLowerCase()]);
  const unknown = header.filter((_, i) => !keys[i]).map((h) => `"${h}"`);
  if (unknown.length)
    problems.push(
      `unknown column(s) ${unknown.join(', ')}: use page, sc, description, selector, severity, id`,
    );
  return data.map((cells) => {
    const raw: Raw = {};
    cells.forEach((cell, i) => {
      const key = keys[i];
      if (key && cell.trim() !== '') raw[key] = cell.trim();
    });
    return raw;
  });
}

function rowsFromJson(text: string, problems: string[]): Raw[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    problems.push(`not valid JSON: ${(err as Error).message}`);
    return [];
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { issues?: unknown }).issues)
      ? (data as { issues: unknown[] }).issues
      : undefined;
  if (!list) {
    problems.push('expected an array of issues, or an object with an "issues" array');
    return [];
  }
  return list.map((item) => {
    const raw: Raw = {};
    if (item && typeof item === 'object')
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        const key = COLUMNS[k.toLowerCase()];
        if (key) raw[key] = v;
      }
    return raw;
  });
}

const str = (v: unknown) =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';

/** Parses and validates an audit file. Throws AuditParseError listing every problem with its row. */
export function parseAudit(text: string, format: AuditFormat): AuditIssue[] {
  const problems: string[] = [];
  const raws = format === 'csv' ? rowsFromCsv(text, problems) : rowsFromJson(text, problems);
  const issues: AuditIssue[] = [];
  const ids = new Set<string>();
  raws.forEach((raw, i) => {
    const where = `row ${i + 1}`;
    const page = str(raw.page);
    const description = str(raw.description);
    const scText = Array.isArray(raw.wcag) ? raw.wcag.map(str).join(' ') : str(raw.wcag);
    const wcag = parseScList(scText);
    const before = problems.length;
    if (!page) problems.push(`${where}: "page" is required (a URL or a saved HTML file)`);
    else if (!/^https?:\/\//i.test(page) && !/\.html?$/i.test(page.split(/[?#]/)[0] ?? ''))
      problems.push(`${where}: "page" must be an http(s) URL or a saved .html file, got "${page}"`);
    if (!description) problems.push(`${where}: "description" is required`);
    if (!wcag.length) problems.push(`${where}: "sc" needs a WCAG success criterion such as 1.4.3`);
    for (const sc of wcag)
      if (!getSuccessCriterion(sc))
        problems.push(`${where}: ${sc} is not a WCAG 2.2 success criterion`);
    const id = str(raw.id) || `row-${i + 1}`;
    if (ids.has(id)) problems.push(`${where}: duplicate id "${id}"`);
    ids.add(id);
    if (problems.length > before) return;
    const selector = str(raw.selector);
    const severity = str(raw.severity);
    issues.push({
      id,
      page,
      wcag,
      description,
      ...(selector ? { selector } : {}),
      ...(severity ? { severity } : {}),
    });
  });
  if (!problems.length && !issues.length) problems.push('the audit file has no issues');
  if (problems.length) throw new AuditParseError(problems);
  return issues;
}

/** True for http(s) URLs; anything else is a saved page path. */
export const isUrlPage = (page: string) => /^https?:\/\//i.test(page);

/**
 * The key an audit page and a finding's page URL are compared on: for URLs the origin, path
 * (no trailing slash) and query, without the fragment; for saved pages the normalized path.
 */
export function pageKey(page: string): string {
  if (isUrlPage(page)) {
    const u = new URL(page);
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
    return `${u.origin.toLowerCase()}${path}${u.search}`;
  }
  return posix.normalize(page.replace(/\\/g, '/')).replace(/^(\.\/)+/, '');
}
