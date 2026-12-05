import {
  explainRule,
  renderRuleExplanation,
  suggestRules,
  type RuleExplanation,
} from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InputError } from '../safety.js';
import { explainRuleInput, explainRuleOutput } from '../schemas.js';
import { truncate } from '../format.js';
import { toolResult } from './shared.js';

export const EXPLAIN_RULE_DESCRIPTION = `Explain a Clear A11Y rule: what it checks, why it matters (its WCAG success criteria, each with a W3C Understanding link, and who it affects), how to fix it with code, correct-pattern example pages, and how to verify a fix (the re-scan call and a manual check). Use it when a finding's rule is unfamiliar or the user asks why something is a barrier. Answers come from Clear A11Y's own rule docs, built into the server: no network, no model.`;

export function runExplainRule(ruleId: string): RuleExplanation {
  const e = explainRule(ruleId);
  if (!e) {
    const near = suggestRules(ruleId);
    throw new InputError(
      `Unknown rule "${truncate(ruleId, 128)}".${near.length ? ` Did you mean: ${near.join(', ')}?` : ''} list_rules shows every rule.`,
    );
  }
  return e;
}

export function registerExplainRule(server: McpServer): void {
  server.registerTool(
    'explain_rule',
    {
      title: 'Explain a rule and how to fix it',
      description: EXPLAIN_RULE_DESCRIPTION,
      inputSchema: explainRuleInput,
      outputSchema: explainRuleOutput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ ruleId }) => {
      const e = runExplainRule(ruleId);
      return toolResult({ ...e }, renderRuleExplanation(e));
    },
  );
}
