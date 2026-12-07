import type { Finding, RunDiff } from '@clear-a11y/core';

export interface DiffTextOptions {
  /** Findings listed per section before "… and N more". Default 10. */
  maxPerList?: number;
  /** ANSI colours (red for new, green for fixed). Default false. */
  color?: boolean;
  /** Also list recurring findings, not just their count. Default false. */
  showRecurring?: boolean;
  /** Messages longer than this are cut with "…". Default 120. */
  messageChars?: number;
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;

const ANSI = { red: 31, green: 32, dim: 2, bold: 1 } as const;
type Style = keyof typeof ANSI;

/** Where a finding is: path (or full URL off the first page's origin), state and viewport. */
function where(f: Finding, origin: string | undefined): string {
  let place = f.page.url;
  try {
    const u = new URL(f.page.url);
    // Non-special schemes such as app: have the opaque origin "null"; keep those URLs whole.
    if (origin && origin !== 'null' && u.origin === origin) place = `${u.pathname}${u.search}`;
  } catch {
    // Repo findings use "repo:<file>" page URLs; show them as they are.
  }
  const extra = [
    f.page.state !== 'default' && f.page.state !== 'source' ? f.page.state : '',
    f.page.viewport !== 'desktop' && f.page.viewport !== 'none' ? f.page.viewport : '',
  ].filter(Boolean);
  return extra.length ? `${place} [${extra.join(', ')}]` : place;
}

/**
 * A short terminal summary of a run diff: one headline, then the new and fixed findings (one or
 * two lines each), then how many findings recur or could not be re-checked.
 */
export function diffToText(diff: RunDiff, options: DiffTextOptions = {}): string {
  const max = options.maxPerList ?? 10;
  const paint = (style: Style, text: string) =>
    options.color ? `\u001b[${ANSI[style]}m${text}\u001b[0m` : text;
  const { summary } = diff;
  const all = [...diff.new, ...diff.fixed, ...diff.recurring, ...diff.unverified];
  const origin = (() => {
    try {
      return new URL(diff.current.targets[0] ?? all[0]?.page.url ?? '').origin;
    } catch {
      return undefined;
    }
  })();

  const head = diff.baseline
    ? [
        paint(summary.new ? 'red' : 'dim', `${summary.new} new`),
        paint(summary.fixed ? 'green' : 'dim', `${summary.fixed} fixed`),
        `${summary.recurring} recurring`,
      ].join(', ')
    : `First run: ${summary.new} finding(s)`;
  const v = summary.newByTier.violation;
  const lines = [
    `${head}${v ? ` (${paint('red', `${v} new violation${v === 1 ? '' : 's'}`)})` : ''}`,
  ];

  const section = (title: string, mark: string, style: Style, items: readonly Finding[]) => {
    if (!items.length) return;
    lines.push('', paint('bold', `${title} (${items.length})`));
    for (const f of items.slice(0, max)) {
      lines.push(
        `  ${paint(style, mark)} ${f.tier.padEnd(12)} ${f.ruleId}  ${f.target.selector}`,
        `      ${clip(f.message.replace(/\s+/g, ' '), options.messageChars ?? 120)}`,
        `      ${paint('dim', `WCAG ${f.wcag.join(', ')} · ${where(f, origin)}`)}`,
      );
    }
    if (items.length > max) lines.push(`  … and ${items.length - max} more`);
  };
  section(diff.baseline ? 'New' : 'Findings', '+', 'red', diff.new);
  section('Fixed', '-', 'green', diff.fixed);
  if (options.showRecurring) section('Recurring', '=', 'dim', diff.recurring);

  if (summary.unverified)
    lines.push(
      '',
      paint(
        'dim',
        `${summary.unverified} earlier finding(s) not re-checked: their page, state or engine was not scanned this time.`,
      ),
    );
  if (diff.baseline && !summary.new && !summary.fixed)
    lines.push('', paint('dim', 'No change since the last run.'));
  return lines.join('\n') + '\n';
}
