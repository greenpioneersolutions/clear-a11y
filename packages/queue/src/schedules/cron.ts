/**
 * Five-field cron expressions (`minute hour day-of-month month day-of-week`), evaluated in UTC.
 * Supports `*`, numbers, ranges `a-b`, steps `*\/n` and `a-b/n`, lists `a,b`, month and weekday
 * names (`JAN`, `MON`), `7` for Sunday, and the macros `@hourly`, `@daily`, `@midnight`,
 * `@weekly`, `@monthly`, `@yearly` and `@annually`. As in Vixie cron, when both day-of-month and
 * day-of-week are restricted, a day matching either one runs.
 */

export class CronError extends Error {
  override readonly name = 'CronError';
}

export interface CronSchedule {
  /** The expression as given (trimmed). */
  source: string;
  minutes: ReadonlySet<number>;
  hours: ReadonlySet<number>;
  days: ReadonlySet<number>;
  months: ReadonlySet<number>;
  weekdays: ReadonlySet<number>;
  /** False when the day-of-month field is `*`. */
  daysRestricted: boolean;
  weekdaysRestricted: boolean;
}

const MACROS: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
};

const MONTH_NAMES = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];
const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

interface FieldSpec {
  name: string;
  min: number;
  max: number;
  names?: string[];
  /** Value of names[0]. */
  nameBase?: number;
}

const FIELDS: FieldSpec[] = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: MONTH_NAMES, nameBase: 1 },
  { name: 'day of week', min: 0, max: 7, names: DAY_NAMES, nameBase: 0 },
];

function parseValue(raw: string, spec: FieldSpec): number {
  const upper = raw.toUpperCase();
  const named = spec.names?.indexOf(upper) ?? -1;
  if (named >= 0) return named + (spec.nameBase ?? 0);
  if (!/^\d{1,2}$/.test(raw))
    throw new CronError(`${spec.name}: "${raw}" is not a number${spec.names ? ' or name' : ''}`);
  const n = Number(raw);
  if (n < spec.min || n > spec.max)
    throw new CronError(`${spec.name}: ${n} is outside ${spec.min}-${spec.max}`);
  return n;
}

function parseField(field: string, spec: FieldSpec): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^([^/]+)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) throw new CronError(`${spec.name}: "${part}" is not valid`);
    const range = m[1] as string;
    const step = m[2] === undefined ? 1 : Number(m[2]);
    if (step < 1) throw new CronError(`${spec.name}: step must be at least 1`);
    let lo: number;
    let hi: number;
    if (range === '*') {
      lo = spec.min;
      hi = spec.max === 7 ? 6 : spec.max;
    } else if (range.includes('-')) {
      const [a, b] = range.split('-');
      lo = parseValue(a ?? '', spec);
      hi = parseValue(b ?? '', spec);
      if (lo > hi) throw new CronError(`${spec.name}: range ${range} runs backwards`);
    } else {
      lo = parseValue(range, spec);
      hi = m[2] === undefined ? lo : spec.max === 7 ? 6 : spec.max;
    }
    for (let v = lo; v <= hi; v += step) out.add(spec.max === 7 && v === 7 ? 0 : v);
  }
  return out;
}

/** Parses a cron expression. Throws `CronError` with a readable message. */
export function parseCron(expression: string): CronSchedule {
  const source = expression.trim();
  const expanded = MACROS[source.toLowerCase()] ?? source;
  const fields = expanded.split(/\s+/);
  if (fields.length !== 5)
    throw new CronError(
      `expected 5 fields (minute hour day-of-month month day-of-week) or a macro like @daily; got ${fields.length}`,
    );
  const [minutes, hours, days, months, weekdays] = fields.map((f, i) =>
    parseField(f, FIELDS[i] as FieldSpec),
  ) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>];
  return {
    source,
    minutes,
    hours,
    days,
    months,
    weekdays,
    daysRestricted: fields[2] !== '*',
    weekdaysRestricted: fields[4] !== '*',
  };
}

function dayMatches(c: CronSchedule, d: Date): boolean {
  const dom = c.days.has(d.getUTCDate());
  const dow = c.weekdays.has(d.getUTCDay());
  if (c.daysRestricted && c.weekdaysRestricted) return dom || dow;
  return dom && dow;
}

/**
 * The first time strictly after `after` (UTC, whole minutes) that the schedule runs. Throws when
 * it never runs within five years (for example `0 0 31 2 *`).
 */
export function nextRun(cron: CronSchedule, after: Date): Date {
  const t = new Date(after.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  const limit = after.getTime() + 5 * 366 * 24 * 3600 * 1000;
  while (t.getTime() <= limit) {
    if (!cron.months.has(t.getUTCMonth() + 1)) {
      t.setUTCMonth(t.getUTCMonth() + 1, 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(cron, t)) {
      t.setUTCDate(t.getUTCDate() + 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!cron.hours.has(t.getUTCHours())) {
      t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!cron.minutes.has(t.getUTCMinutes())) {
      t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    return t;
  }
  throw new CronError(`"${cron.source}" never runs`);
}

/** The shortest gap between consecutive runs over the next `samples` runs, in milliseconds. */
export function shortestInterval(cron: CronSchedule, from: Date, samples = 50): number {
  let prev = nextRun(cron, from);
  let min = Infinity;
  for (let i = 0; i < samples; i++) {
    const next = nextRun(cron, prev);
    min = Math.min(min, next.getTime() - prev.getTime());
    prev = next;
  }
  return min;
}
