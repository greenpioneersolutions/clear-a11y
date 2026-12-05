import { listRules, renderRuleList, type RuleFilter } from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { paginate } from '../format.js';
import { listRulesInput, listRulesOutput } from '../schemas.js';
import { toolResult } from './shared.js';

export type ListRulesArgs = z.infer<z.ZodObject<typeof listRulesInput>>;

export const LIST_RULES_DESCRIPTION = `List the rules Clear A11Y checks, filtered by engine or layer (static, keyboard, states, visual, at, widgets, ai, persona, repo), WCAG success criterion, tier, source (engine, ai, axe, lint) or text. Each rule has its WCAG criteria, default tier, engine and doc page link. Use explain_rule for the details of one rule.`;

export function runListRules(args: ListRulesArgs) {
  const filter: RuleFilter = {
    ...(args.engine ? { engine: args.engine } : {}),
    ...(args.wcag ? { wcag: args.wcag } : {}),
    ...(args.tier ? { tier: args.tier } : {}),
    ...(args.source ? { source: args.source } : {}),
    ...(args.query ? { query: args.query } : {}),
  };
  const page = paginate(listRules(filter), args.offset ?? 0, args.limit ?? 50);
  return {
    total: page.total,
    offset: page.offset,
    limit: page.limit,
    nextOffset: page.nextOffset,
    rules: page.items.map((r) => ({
      id: r.id,
      title: r.title,
      wcag: r.wcag,
      tier: r.tier,
      engine: r.engine,
      source: r.source,
      docUrl: r.doc.url,
    })),
    items: page.items,
  };
}

export function registerListRules(server: McpServer): void {
  server.registerTool(
    'list_rules',
    {
      title: 'List rules',
      description: LIST_RULES_DESCRIPTION,
      inputSchema: listRulesInput,
      outputSchema: listRulesOutput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const { items, ...out } = runListRules(args);
      return toolResult(out, renderRuleList(items, out));
    },
  );
}
