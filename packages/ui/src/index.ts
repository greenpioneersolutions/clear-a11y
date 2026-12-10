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
export {
  filterByTier,
  groupFindings,
  groupKey,
  GROUP_CHOOSE,
  GROUP_LABEL,
  GROUP_NOUN,
  GROUP_PLURAL,
  NO_WCAG,
  type FindingGroup,
} from './findings/group.js';
export { pageOf, paginate, type PageSlice } from './findings/paging.js';
export { formatRoute, parseRoute, type Route, type ViewId } from './report-app/route.js';
export { SHELL_CSS } from './report-app/shell-css.js';
export { REPORT_APP_JS } from './report-app.generated.js';
