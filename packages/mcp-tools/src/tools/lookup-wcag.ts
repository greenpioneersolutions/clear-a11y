import { lookupWcag, renderWcagLookup, type WcagLookup } from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { lookupWcagInput, lookupWcagOutput } from '../schemas.js';
import { toolResult } from './shared.js';

export const LOOKUP_WCAG_DESCRIPTION = `Look up WCAG 2.2 success criteria by number ("2.4.7"), guideline ("2.4") or title words ("focus visible"): title, level, principle, the W3C Understanding link (read it for what the criterion requires), the Clear A11Y rules that test it, and whether automated coverage exists, with benchmark recall on Clear A11Y's seeded fixtures. Use it for standards questions. Coverage describes Clear A11Y's checks, never whether a page conforms.`;

export function runLookupWcag(query: string, limit?: number): WcagLookup {
  return lookupWcag(query, limit ? { limit } : {});
}

export function registerLookupWcag(server: McpServer): void {
  server.registerTool(
    'lookup_wcag',
    {
      title: 'Look up a WCAG success criterion',
      description: LOOKUP_WCAG_DESCRIPTION,
      inputSchema: lookupWcagInput,
      outputSchema: lookupWcagOutput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ query, limit }) => {
      const out = runLookupWcag(query, limit);
      return toolResult({ ...out }, renderWcagLookup(out));
    },
  );
}
