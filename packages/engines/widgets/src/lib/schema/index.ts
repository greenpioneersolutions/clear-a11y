import type { Page } from '@clear-a11y/browser';
import { evaluateWidgetRelationships } from '../../rules/widget-relationships.js';
import type { Problem } from '../types.js';
import { collectSchemaNodes, MAX_SCHEMA_NODES } from './collect.js';
import { parseSnippet } from './snippet.js';

export interface SnippetCheck {
  problems: Problem[];
  /** Elements read from the snippet. */
  elements: number;
  /** The snippet was cut short (too long or too many elements). */
  truncated: boolean;
}

/**
 * Runs the widget schema check on an HTML or JSX component snippet, without a browser. Only
 * attributes written in the markup count: values computed at runtime (JSX expressions other than
 * string literals) and what components render are unknown, so nothing that depends on them is
 * reported.
 */
export function checkWidgetSnippet(html: string): SnippetCheck {
  const { nodes, truncated } = parseSnippet(html);
  return {
    problems: evaluateWidgetRelationships(nodes, { truncated }),
    elements: nodes.length,
    truncated,
  };
}

/**
 * Runs the widget schema check on the page as it is now. With `subjects`, keeps only problems
 * about those elements (a widget a contract just opened).
 */
export async function checkPageRelationships(
  page: Page,
  subjects?: readonly string[],
): Promise<Problem[]> {
  const snapshot = await page.evaluate(collectSchemaNodes, MAX_SCHEMA_NODES);
  const problems = evaluateWidgetRelationships(snapshot.nodes, { truncated: snapshot.truncated });
  return subjects ? problems.filter((p) => subjects.includes(p.selector)) : problems;
}
