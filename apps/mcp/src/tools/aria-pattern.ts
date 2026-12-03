import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ariaPatternInput, ariaPatternOutput as outputSchema } from '../schemas.js';
import { ariaPatternOutput } from './knowledge-tools.js';
import { toolResult } from './shared.js';
export function registerAriaPattern(server: McpServer): void {
  server.registerTool(
    'aria_pattern',
    {
      title: 'Explain a tested ARIA widget pattern',
      description:
        'Return repository-owned executable-contract knowledge for one of eight supported widget patterns, including tested interactions, related rules, every WCAG link, APG link, and non-conformance notice.',
      inputSchema: ariaPatternInput,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const out = ariaPatternOutput(args);
      return toolResult(
        out,
        `${out.pattern.title}\n${out.pattern.summary}\n${out.pattern.wcag.map((c) => `${c.sc}: ${c.link}`).join('\n')}\nAPG: ${out.pattern.apgLink}\n\n${out.notice}`,
      );
    },
  );
}
