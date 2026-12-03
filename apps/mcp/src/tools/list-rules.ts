import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { listRulesInput, listRulesOutput as outputSchema } from '../schemas.js';
import { listRulesOutput } from './knowledge-tools.js';
import { toolResult } from './shared.js';
export function registerListRules(server: McpServer): void {
  server.registerTool(
    'list_rules',
    {
      title: 'List registered accessibility rules',
      description:
        'List registered rule summaries in deterministic rule-ID order, optionally filtered by engine, layer, exact WCAG success criterion, and tier with all supplied filters combined using AND.',
      inputSchema: listRulesInput,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const out = listRulesOutput(args);
      return toolResult(
        out,
        `${out.rules.map((r) => `${r.id} [${r.tier}] ${r.wcag.map((c) => `${c.sc} ${c.link}`).join(', ')}`).join('\n')}\n\n${out.notice}`,
      );
    },
  );
}
