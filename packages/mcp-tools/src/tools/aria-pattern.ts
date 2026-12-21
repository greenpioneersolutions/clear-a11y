import {
  ariaPattern,
  listPatterns,
  renderPattern,
  type PatternExplanation,
} from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { truncate } from '../format.js';
import { InputError } from '../safety.js';
import { ariaPatternInput, ariaPatternOutput } from '../schemas.js';
import { toolResult } from './shared.js';

export const ARIA_PATTERN_DESCRIPTION = `The keyboard contract Clear A11Y tests for a widget (tabs, menu button, menubar, combobox, listbox, dialog, disclosure, grid, tree, radio group, slider...): which keys it presses and what it expects, what each relationship attribute (aria-controls, aria-haspopup, aria-activedescendant) must point at with a correct example, the roles that identify the widget, the rules that report problems with their WCAG criteria, and a link to the ARIA Authoring Practices pattern for the full guidance. Use it before building or fixing a custom widget, and check_widget to test the markup.`;

export function runAriaPattern(name: string): PatternExplanation {
  const p = ariaPattern(name);
  if (!p)
    throw new InputError(
      `No keyboard contract for "${truncate(name, 64)}". Known widgets: ${listPatterns()
        .map((x) => x.kind)
        .join(', ')}.`,
    );
  return p;
}

export function registerAriaPattern(server: McpServer): void {
  server.registerTool(
    'aria_pattern',
    {
      title: 'Keyboard contract for a widget',
      description: ARIA_PATTERN_DESCRIPTION,
      inputSchema: ariaPatternInput,
      outputSchema: ariaPatternOutput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ name }) => {
      const p = runAriaPattern(name);
      return toolResult({ ...p }, renderPattern(p));
    },
  );
}
