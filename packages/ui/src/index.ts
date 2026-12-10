export { COLORS, type Palette } from './tokens/colors.js';
export {
  TIERS,
  TIER_LABEL,
  type AppFinding,
  type GroupBy,
  type ReportAppData,
  type Tier,
} from './types.js';
export {
  buildSearchIndex,
  searchIndex,
  tokenize,
  type SearchDoc,
  type SearchHit,
  type SearchIndex,
  type SearchKind,
} from './search/search.js';
