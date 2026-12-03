export * from './constants.js';
export * from './schema.js';
export { KnowledgeError } from './query.js';

import { loadKnowledgeIndex } from './load.js';
import { createKnowledgeQueries } from './query.js';

const api = createKnowledgeQueries(loadKnowledgeIndex());
export const getKnowledgeIndex = api.getKnowledgeIndex;
export const getRule = api.getRule;
export const getWcag = api.getWcag;
export const explainRule = api.explainRule;
export const lookupWcag = api.lookupWcag;
export const getAriaPattern = api.getAriaPattern;
export const listRules = api.listRules;
export const guidanceForRule = api.guidanceForRule;
