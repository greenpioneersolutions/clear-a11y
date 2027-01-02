import type { SQLInputValue } from 'node:sqlite';
import type { Tier } from '@clear-a11y/core';
import type { FindingStatus } from './lifecycle.js';
import type { ParsedQuery } from './query.js';
import type { TierCounts } from './site-map.js';

/**
 * Accessibility search over the Atlas store (RFC 0003, delivery step 5): result types and the SQL
 * filters for a parsed query. Every condition is a fixed SQL fragment with bound parameters; user
 * text only ever reaches SQLite as a parameter, and free text only as a quoted FTS5 string
 * (`ftsMatchExpression`). Nothing here produces findings or changes tiers.
 */

export const SEARCH_KINDS = ['findings', 'pages', 'all'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchOptions {
  /** The time `scanned:` ages are measured against. */
  now: Date;
  /** Which lists to fill. Default: `all`. The other list comes back empty. */
  kind?: SearchKind;
  /** Page size of each list (`DEFAULT_LIMIT`, at most `MAX_LIMIT`). */
  limit?: number;
  offset?: number;
}

/** One `finding_status` row that matched. */
export interface FindingHit {
  url: string;
  /** The site's origin; none for repo and app targets. */
  site?: string;
  viewport: string;
  state: string;
  findingId: string;
  ruleId: string;
  tier: Tier;
  wcag: string[];
  status: FindingStatus;
  message: string;
  selector: string;
  lastSeenAt: string;
  fixedInScan?: string;
}

/** One page that matched. */
export interface PageHit {
  url: string;
  site?: string;
  lastScanned?: string;
  /** No scan has stored a view of this page: only discovery knows it. */
  neverScanned: boolean;
  /** Open findings by tier. */
  open: TierCounts;
  /** Findings a later scan couldn't prove fixed. */
  notRechecked: number;
}

export interface SearchResult {
  /** The query as searched (parsed, or re-read in canonical form). */
  query: ParsedQuery;
  /** Sorted by tier (violation first), then URL, then rule. `total` counts every match. */
  findings: { total: number; items: FindingHit[] };
  /** Sorted by URL. `total` counts every match. */
  pages: { total: number; items: PageHit[] };
  /** The parser's warnings, and terms the search ignored. */
  warnings: string[];
}

/** A named query. Built-ins ship with Atlas and can't be changed or deleted. */
export interface SavedSearch {
  name: string;
  /** Canonical query text (`formatQuery`). */
  query: string;
  createdBy?: string;
  builtIn: boolean;
  createdAt: string;
}

/** The longest saved search name. */
export const MAX_SAVED_SEARCH_NAME = 100;

/** Findings with no `status:` token: everything not fixed. */
export const DEFAULT_FINDING_STATUSES: readonly FindingStatus[] = ['open', 'not-rechecked'];

export interface SqlFilter {
  where: string[];
  params: SQLInputValue[];
}

export interface SearchSql {
  /** Conditions on `finding_status fs`, `page p` and `site s`; undefined when no finding can match. */
  findings?: SqlFilter;
  /** Conditions on `page p` and `site s`. */
  pages: SqlFilter;
}

const DAY_MS = 86_400_000;

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(', ');

/** Conditions on one finding (`alias` is `fs` or `f`): tier, criterion, rule and status. */
function findingConditions(
  q: ParsedQuery,
  statuses: readonly string[],
  alias: 'fs' | 'f',
): SqlFilter {
  const where: string[] = [];
  const params: SQLInputValue[] = [];
  if (q.tiers.length > 0) {
    where.push(`${alias}.tier IN (${placeholders(q.tiers.length)})`);
    params.push(...q.tiers);
  }
  if (q.wcag.length > 0) {
    where.push(
      `EXISTS (SELECT 1 FROM json_each(${alias}.wcag) w WHERE w.value IN (${placeholders(q.wcag.length)}))`,
    );
    params.push(...q.wcag);
  }
  if (q.rules.length > 0) {
    const ors: string[] = [];
    for (const rule of q.rules) {
      if (rule.endsWith('*') || rule.endsWith('/')) {
        const prefix = rule.endsWith('*') ? rule.slice(0, -1) : rule;
        ors.push(`substr(${alias}.rule_id, 1, ?) = ?`);
        params.push(prefix.length, prefix);
      } else {
        ors.push(`${alias}.rule_id = ?`);
        params.push(rule);
      }
    }
    where.push(`(${ors.join(' OR ')})`);
  }
  where.push(`${alias}.status IN (${placeholders(statuses.length)})`);
  params.push(...statuses);
  return { where, params };
}

/** Conditions on the page (`p`, `s`): site and last scan. */
function pageConditions(q: ParsedQuery, now: Date): SqlFilter {
  const where: string[] = [];
  const params: SQLInputValue[] = [];
  if (q.sites.length > 0) {
    const ors: string[] = [];
    for (const site of q.sites) {
      if (site.includes('://')) {
        ors.push('s.origin = ?');
        params.push(site);
      } else {
        ors.push('s.origin IN (?, ?)');
        params.push(`https://${site}`, `http://${site}`);
      }
    }
    where.push(`(${ors.join(' OR ')})`);
  }
  if (q.scanned.length > 0) {
    const ors: string[] = [];
    for (const { op, days } of q.scanned) {
      const cutoff = new Date(now.getTime() - days * DAY_MS).toISOString();
      ors.push(
        op === '>'
          ? '(p.last_scanned IS NOT NULL AND julianday(p.last_scanned) < julianday(?))'
          : '(p.last_scanned IS NOT NULL AND julianday(p.last_scanned) >= julianday(?))',
      );
      params.push(cutoff);
    }
    where.push(`(${ors.join(' OR ')})`);
  }
  return { where, params };
}

/** `(ac.id = ? OR ac.display_name = ? COLLATE NOCASE) OR …` for each client. */
function actorMatch(clients: readonly string[], params: SQLInputValue[]): string {
  const ors = clients.map((c) => {
    params.push(c, c);
    return '(ac.id = ? OR ac.display_name = ? COLLATE NOCASE)';
  });
  return `(${ors.join(' OR ')})`;
}

/**
 * The SQL filters for a parsed query. `match` is the FTS5 expression for its free text, if any.
 *
 * Findings: filters AND together, the values of one key OR. With no `status:` token a finding must
 * not be fixed; `status:never-scanned` alone leaves no finding. `client:` means the finding's last
 * sighting came from that actor.
 *
 * Pages: free text searches the page index (URL, path, site name). `tier:`, `wcag:`, `rule:` and
 * the finding statuses mean the page has at least one such finding (not fixed, when there is no
 * `status:`). `status:never-scanned` means no scan stored a view of it; a never-scanned page has
 * no findings, so it never matches alongside `tier:`, `wcag:` or `rule:`. `client:` means a scan
 * from that actor looked at it.
 */
export function buildSearchSql(q: ParsedQuery, now: Date, match: string | undefined): SearchSql {
  const findingStatuses = q.statuses.filter((s): s is FindingStatus => s !== 'never-scanned');
  const neverScanned = q.statuses.includes('never-scanned');

  // Findings.
  let findings: SqlFilter | undefined;
  if (q.statuses.length === 0 || findingStatuses.length > 0) {
    const f = findingConditions(
      q,
      findingStatuses.length > 0 ? findingStatuses : DEFAULT_FINDING_STATUSES,
      'fs',
    );
    const page = pageConditions(q, now);
    const where = [...f.where, ...page.where];
    const params = [...f.params, ...page.params];
    if (q.clients.length > 0) {
      where.push(
        `EXISTS (SELECT 1 FROM scan sc JOIN actor ac ON ac.id = sc.actor_id
                 WHERE sc.id = fs.last_seen_scan AND ${actorMatch(q.clients, params)})`,
      );
    }
    if (match !== undefined) {
      where.push(
        `(fs.page_id, fs.viewport, fs.finding_id) IN
           (SELECT page_id, viewport, finding_id FROM finding_fts WHERE finding_fts MATCH ?)`,
      );
      params.push(match);
    }
    findings = { where, params };
  }

  // Pages.
  const page = pageConditions(q, now);
  const where = [...page.where];
  const params = [...page.params];
  const findingFilter = q.tiers.length > 0 || q.wcag.length > 0 || q.rules.length > 0;
  const hasFinding = (statuses: readonly string[]): string => {
    const f = findingConditions(q, statuses, 'f');
    params.push(...f.params);
    return `EXISTS (SELECT 1 FROM finding_status f WHERE f.page_id = p.id AND ${f.where.join(' AND ')})`;
  };
  if (q.statuses.length === 0) {
    if (findingFilter) where.push(hasFinding(DEFAULT_FINDING_STATUSES));
  } else {
    const ors: string[] = [];
    if (neverScanned && !findingFilter)
      ors.push('NOT EXISTS (SELECT 1 FROM scan_view v WHERE v.page_id = p.id)');
    if (findingStatuses.length > 0) ors.push(hasFinding(findingStatuses));
    where.push(ors.length > 0 ? `(${ors.join(' OR ')})` : '0');
  }
  if (q.clients.length > 0) {
    where.push(
      `EXISTS (SELECT 1 FROM scan_view v JOIN scan sc ON sc.id = v.scan_id
               JOIN actor ac ON ac.id = sc.actor_id
               WHERE v.page_id = p.id AND ${actorMatch(q.clients, params)})`,
    );
  }
  if (match !== undefined) {
    where.push('p.id IN (SELECT rowid FROM page_fts WHERE page_fts MATCH ?)');
    params.push(match);
  }
  return { ...(findings ? { findings } : {}), pages: { where, params } };
}
