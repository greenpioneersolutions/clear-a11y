import { checkWidgetSnippet, widgetRelationshipsRule } from '@clear-a11y/engine-widgets';
import { KNOWLEDGE } from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { truncate, untrustedBlock, UNTRUSTED_NOTICE } from '../format.js';
import { checkWidgetInput, checkWidgetOutput } from '../schemas.js';
import { toolResult } from './shared.js';

export const CHECK_WIDGET_DESCRIPTION = `Check a component's markup (HTML, or the JSX it returns) for widget parts that point at the wrong roles, before the code lands: aria-haspopup that doesn't match the role of the popup it controls, a combobox that controls something other than a listbox, tree, grid or dialog, aria-activedescendant pointing outside the widget or at something other than its items (an option in the combobox listbox), and tabs whose aria-controls doesn't reach a tabpanel. Offline, no browser. Same check as the widgets/widget-relationships rule (WCAG 4.1.2). Values set only at runtime and what child components render are unknown, so also scan the running page with scan_url.`;

const NOTE =
  'Only relationships written in this markup are checked. Missing ids and invalid ARIA values are not repeated here (axe-core reports them in scan_url), and attributes set by script, JSX expressions other than string literals and what child components render are skipped. An empty result does not mean the component is accessible: run scan_url on the running page and test it with the keyboard (aria_pattern).';

/** Rendered problem fields, capped like scan findings. */
const MESSAGE_LIMIT = 500;

export interface CheckWidgetOutput {
  [key: string]: unknown;
  ruleId: string;
  docUrl: string | null;
  elements: number;
  truncated: boolean;
  problems: {
    kind: string;
    tier: 'violation' | 'likely' | 'needs-review';
    wcag: string[];
    element: string;
    line: number | null;
    target: string;
    targetRole: string | null;
    expected: string[];
    message: string;
  }[];
  fix: string;
  note: string;
  untrusted: string;
}

export function runCheckWidget(html: string): CheckWidgetOutput {
  const result = checkWidgetSnippet(html);
  const rule = widgetRelationshipsRule;
  return {
    ruleId: rule.id,
    docUrl: KNOWLEDGE.rules.find((r) => r.id === rule.id)?.doc.url ?? null,
    elements: result.elements,
    truncated: result.truncated,
    problems: result.problems.map((p) => {
      const data = p.data ?? {};
      const line = data['line'];
      const role = data['targetRole'];
      const expected = data['expected'];
      return {
        kind: String(data['kind'] ?? ''),
        tier: p.tier,
        wcag: p.wcag,
        element: truncate(p.selector, 200),
        line: typeof line === 'number' ? line : null,
        target: truncate(String(data['target'] ?? ''), 200),
        targetRole: typeof role === 'string' ? role : null,
        expected: Array.isArray(expected) ? expected.map(String) : [],
        message: truncate(p.message, MESSAGE_LIMIT),
      };
    }),
    fix: rule.fix ?? '',
    note: NOTE,
    untrusted: UNTRUSTED_NOTICE,
  };
}

export function renderCheckWidget(out: CheckWidgetOutput): string {
  const head = out.problems.length
    ? `${out.problems.length} widget relationship problem(s) in ${out.elements} element(s) (${out.ruleId}, WCAG 4.1.2):`
    : `No broken widget relationships found in ${out.elements} element(s).`;
  const body = out.problems
    .map((p) => `- [${p.tier}] ${p.kind} at ${p.element}: ${p.message}`)
    .join('\n');
  return [
    head,
    ...(body ? [untrustedBlock(body), `How to fix: ${out.fix}`] : []),
    ...(out.truncated ? ['The snippet was cut short; split it into smaller components.'] : []),
    ...(out.docUrl ? [`Rule: ${out.docUrl}`] : []),
    out.note,
  ].join('\n\n');
}

export function registerCheckWidget(server: McpServer): void {
  server.registerTool(
    'check_widget',
    {
      title: 'Check widget relationships in a snippet',
      description: CHECK_WIDGET_DESCRIPTION,
      inputSchema: checkWidgetInput,
      outputSchema: checkWidgetOutput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ html }) => {
      const out = runCheckWidget(html);
      return toolResult(out, renderCheckWidget(out));
    },
  );
}
