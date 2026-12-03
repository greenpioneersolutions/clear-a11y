import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { explainRuleInput, explainRuleOutput as outputSchema } from '../schemas.js';
import { toolResult } from './shared.js';
import { explainRuleOutput } from './knowledge-tools.js';

export function registerExplainRule(server: McpServer): void {
  server.registerTool(
    'explain_rule',
    {
      title: 'Explain a Clear A11Y rule',
      description:
        'Return the exact repository-owned rule knowledge, detailed fix guidance, fixtures, WCAG links, seeded-fixture coverage, and non-conformance notice for one registered rule ID.',
      inputSchema: explainRuleInput,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const out = explainRuleOutput(args);
      return toolResult(
        out,
        `${out.rule.title} (${out.rule.id})\n${out.rule.wcag.map((criterion) => `${criterion.sc}: ${criterion.link}`).join('\n')}\n${out.rule.fix.text}\n\n${out.notice}`,
      );
    },
  );
}
