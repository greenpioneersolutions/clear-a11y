/** Minimal surface of `node:sqlite`'s DatabaseSync that migrations need. */
export interface SqlExec {
  exec(sql: string): void;
  prepare(sql: string): { get(...params: never[]): unknown };
}

/**
 * Atlas schema migrations (RFC 0003), applied in order at startup. `PRAGMA user_version` records
 * how many ran. Forward only: never edit a released migration; append a new one.
 *
 * Times in `*_at` columns are ISO 8601 strings, so they sort as text.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE actor (
     id           TEXT PRIMARY KEY,
     kind         TEXT NOT NULL CHECK (kind IN ('client', 'person', 'anonymous')),
     client_type  TEXT,
     display_name TEXT NOT NULL,
     first_seen   TEXT NOT NULL,
     last_seen    TEXT NOT NULL
   );
   CREATE TABLE site (
     id           INTEGER PRIMARY KEY,
     origin       TEXT NOT NULL UNIQUE,
     display_name TEXT NOT NULL,
     url_rules    TEXT,
     created_at   TEXT NOT NULL
   );
   CREATE TABLE page (
     id            INTEGER PRIMARY KEY,
     site_id       INTEGER REFERENCES site (id) ON DELETE CASCADE,
     url           TEXT NOT NULL UNIQUE,
     discovered_by TEXT NOT NULL CHECK (discovered_by IN ('sitemap', 'crawl', 'link', 'scan')),
     first_seen    TEXT NOT NULL,
     last_scanned  TEXT
   );
   CREATE INDEX page_site ON page (site_id, url);
   CREATE TABLE scan (
     id            TEXT PRIMARY KEY,
     actor_id      TEXT REFERENCES actor (id) ON DELETE SET NULL,
     scan_key      TEXT,
     source        TEXT,
     target        TEXT,
     lifecycle     INTEGER NOT NULL CHECK (lifecycle IN (0, 1)),
     narrowed      TEXT,
     opt_in        TEXT NOT NULL,
     finished_at   TEXT NOT NULL,
     received_at   TEXT NOT NULL,
     tool_version  TEXT NOT NULL,
     report_path   TEXT,
     entry         TEXT,
     counts        TEXT NOT NULL
   );
   CREATE INDEX scan_finished ON scan (finished_at, received_at);
   CREATE INDEX scan_actor ON scan (actor_id, finished_at);
   CREATE TABLE scan_view (
     id             INTEGER PRIMARY KEY,
     scan_id        TEXT NOT NULL REFERENCES scan (id) ON DELETE CASCADE,
     page_id        INTEGER NOT NULL REFERENCES page (id) ON DELETE CASCADE,
     viewport       TEXT NOT NULL,
     loaded_states  TEXT NOT NULL,
     errors         TEXT NOT NULL,
     incomplete     TEXT NOT NULL,
     retest_fixed   TEXT NOT NULL,
     UNIQUE (scan_id, page_id, viewport)
   );
   CREATE INDEX scan_view_page ON scan_view (page_id, viewport);
   CREATE TABLE snapshot (
     id           INTEGER PRIMARY KEY,
     view_id      INTEGER NOT NULL REFERENCES scan_view (id) ON DELETE CASCADE,
     state        TEXT NOT NULL,
     coverage     TEXT NOT NULL CHECK (coverage IN ('covered', 'incomplete', 'scanned', 'not-loaded')),
     UNIQUE (view_id, state)
   );
   CREATE TABLE finding_occurrence (
     snapshot_id  INTEGER NOT NULL REFERENCES snapshot (id) ON DELETE CASCADE,
     finding_id   TEXT NOT NULL,
     rule_id      TEXT NOT NULL,
     tier         TEXT NOT NULL,
     wcag         TEXT NOT NULL,
     selector     TEXT NOT NULL,
     message      TEXT NOT NULL,
     finding      TEXT NOT NULL,
     PRIMARY KEY (snapshot_id, finding_id)
   );
   CREATE INDEX finding_occurrence_rule ON finding_occurrence (rule_id);
   CREATE TABLE finding_status (
     page_id         INTEGER NOT NULL REFERENCES page (id) ON DELETE CASCADE,
     viewport        TEXT NOT NULL,
     state           TEXT NOT NULL,
     finding_id      TEXT NOT NULL,
     rule_id         TEXT NOT NULL,
     tier            TEXT NOT NULL,
     wcag            TEXT NOT NULL,
     status          TEXT NOT NULL CHECK (status IN ('open', 'fixed', 'not-rechecked')),
     first_seen_scan TEXT NOT NULL,
     first_seen_at   TEXT NOT NULL,
     last_seen_scan  TEXT NOT NULL,
     last_seen_at    TEXT NOT NULL,
     fixed_in_scan   TEXT,
     finding         TEXT NOT NULL,
     PRIMARY KEY (page_id, viewport, finding_id)
   );
   CREATE INDEX finding_status_status ON finding_status (status, tier);
   CREATE INDEX finding_status_rule ON finding_status (rule_id);`,
  // 2: a site's maximum scan age for the site map, in days. NULL means the default (90).
  `ALTER TABLE site ADD COLUMN max_age_days INTEGER;`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Runs the migrations the database hasn't had yet, in one transaction. Returns the new version. */
export function migrate(db: SqlExec): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const current = Number(row.user_version);
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `Atlas database schema v${current} is newer than this @clear-a11y/atlas (v${SCHEMA_VERSION}). Upgrade Clear A11Y.`,
    );
  }
  if (current === SCHEMA_VERSION) return current;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (let v = current; v < SCHEMA_VERSION; v++) db.exec(MIGRATIONS[v] as string);
    // PRAGMA does not accept bound parameters; SCHEMA_VERSION is a compile-time integer.
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return SCHEMA_VERSION;
}
