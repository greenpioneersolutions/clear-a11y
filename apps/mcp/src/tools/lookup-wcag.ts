import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { lookupWcagInput, lookupWcagOutput as outputSchema } from '../schemas.js';
import { lookupWcagOutput } from './knowledge-tools.js';
import { toolResult } from './shared.js';
export function registerLookupWcag(server: McpServer): void {
  server.registerTool(
    'lookup_wcag',
    {
      title: 'Look up WCAG knowledge',
      description:
        'Search exact success criteria and bounded literal tokens across core WCAG titles, registered rule metadata, and repository-owned How to fix prose; returns deterministic links, rules, fixture coverage, and the non-conformance notice.',
      inputSchema: lookupWcagInput,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const out = lookupWcagOutput(args);
      return toolResult(
        out,
        `${out.matches.map((m) => `${m.criterion.sc} ${m.criterion.title}: ${m.criterion.link}`).join('\n')}\n\n${out.notice}`,
      );
    },
  );
}
