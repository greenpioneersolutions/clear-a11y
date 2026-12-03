import { createRequire } from 'node:module';
import { KnowledgeError } from './query.js';
import { KnowledgeIndexSchema, type KnowledgeIndex } from './schema.js';

export function loadKnowledgeIndex(): KnowledgeIndex {
  try {
    return KnowledgeIndexSchema.parse(createRequire(import.meta.url)('../index.json'));
  } catch {
    throw new KnowledgeError(
      'INDEX_INVALID',
      'The shipped accessibility knowledge index is invalid.',
    );
  }
}
