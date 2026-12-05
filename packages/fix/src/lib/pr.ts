import { escapeMarkdown } from '@clear-a11y/tickets';
import type { FixItem } from './run.js';

const MAX_TITLE = 120;

/** `fix(a11y): jsx-a11y/alt-text in src/Avatar.tsx:3` */
export function pullRequestTitle(item: Pick<FixItem, 'ruleIds' | 'file' | 'line'>): string {
  const rules = item.ruleIds.map((r) => r.replace(/^repo\//, ''));
  const title = `fix(a11y): ${rules.length > 2 ? `${rules[0]} and ${rules.length - 1} more` : rules.join(', ')} in ${item.file}:${item.line}`;
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title;
}

export function commitMessage(item: FixItem): string {
  return [
    pullRequestTitle(item),
    '',
    `Fixes ${item.findingIds.length === 1 ? 'Clear A11Y finding' : 'Clear A11Y findings'} ${item.findingIds.join(', ')}.`,
    `Drafted by an AI model (${item.model ?? 'unknown model'}) and verified by clear-a11y retest.`,
  ].join('\n');
}

/**
 * The draft pull request's body. Model and finding text is escaped (it may quote repo content),
 * and the body says plainly that the change is AI-suggested and needs a person's review.
 */
export function pullRequestBody(
  item: FixItem,
  context: { provider: string; report: string },
): string {
  const v = item.verification;
  const statuses = v?.statuses.map((s) => `- \`${s.ruleId}\`: **${s.status}**`).join('\n') ?? '';
  return [
    '> [!NOTE]',
    `> **AI-suggested fix.** Drafted by an AI model (provider \`${context.provider}\`${item.model ? `, model \`${item.model}\`` : ''}) and verified by Clear A11Y's deterministic retest. A person must review it before merging. Clear A11Y never merges and never pushes to the default branch.`,
    '',
    '## What was wrong',
    `\`${item.file}\` line ${item.line}${item.component ? ` (component \`${item.component}\`)` : ''}: ${item.ruleIds.map((r) => `\`${r}\``).join(', ')} (tier \`${item.tier}\`).`,
    '',
    '## The change',
    item.explanation ? escapeMarkdown(item.explanation) : 'No explanation was given.',
    ...(item.confidence !== undefined
      ? ['', `Model confidence: ${Math.round(item.confidence * 100)}%.`]
      : []),
    '',
    '## Verification',
    `\`clear-a11y retest ${context.report}\` on a scratch copy of the repo with this change:`,
    '',
    statuses,
    '',
    'No new violation or likely findings anywhere in the repo. The patch guard found no added scripts, URLs, imports, raw HTML, network calls or silenced checks.',
    '',
    '## Before merging',
    '- [ ] The change does what the explanation says, and nothing else.',
    '- [ ] Any text it adds (alt text, labels) is accurate for this product.',
    '- [ ] Checked with a keyboard and, where it matters, a screen reader.',
    '',
    `Finding ids: ${item.findingIds.map((id) => `\`${id}\``).join(', ')}`,
    '',
    '<sub>Opened by `clear-a11y fix --pr`. See https://greenpioneersolutions.github.io/clear-a11y/guides/fixes/</sub>',
  ].join('\n');
}
