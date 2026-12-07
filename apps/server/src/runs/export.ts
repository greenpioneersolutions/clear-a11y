export type ExportCell = string | number | null;
export type ExportRow = Record<string, ExportCell>;

export const RUN_EXPORT_COLUMNS = [
  'run_id',
  'timestamp',
  'repo',
  'commit',
  'source',
  'scope',
  'target_type',
  'pages',
  'total',
  'violation',
  'likely',
  'needs_review',
  'truncated',
] as const;

export const FINDING_EXPORT_COLUMNS = [
  'repo',
  'target',
  'id',
  'rule_id',
  'tier',
  'status',
  'first_seen',
  'last_seen',
  'fixed_at',
  'time_to_fix_ms',
  'reopened',
] as const;

/** A string cell starting with one of these is read as a formula by spreadsheets. */
/** Leading whitespace is skipped first: some spreadsheets trim it and then evaluate the formula. */
const FORMULA_START = /^[ \t\r\n]*[=+\-@]|^[\t\r]/;

function cell(value: ExportCell | undefined): string {
  if (value === null || value === undefined) return '';
  // Numbers are written as numbers: a negative value must stay `-1`, not become `'-1`.
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const guarded = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** RFC 4180 CSV: header row first, `\r\n` line endings, null as an empty cell. */
export function toCsv(rows: readonly ExportRow[], columns: readonly string[]): string {
  const lines = [columns.map((c) => cell(c)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(','));
  return lines.join('\r\n') + '\r\n';
}
