import data from '../generated/knowledge.json' with { type: 'json' };
import type { KnowledgeIndex } from './types.js';

/**
 * The knowledge index generated at build time from docs/rules/**, the rule metadata, the widget
 * keyboard contracts and bench-results/latest.json (see scripts/generate.ts).
 */
export const KNOWLEDGE: KnowledgeIndex = data as unknown as KnowledgeIndex;
