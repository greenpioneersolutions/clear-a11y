import { userInfo } from 'node:os';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { sessionCalibration } from './calibration.js';
import { ReviewSessionSchema, type ReviewSession } from './schema.js';

/**
 * Sessions are plain JSON on the tester's machine, one folder per session:
 *
 *   <root>/<session id>/session.json      the session (resumable)
 *   <root>/<session id>/calibration.json  every verdict in the desktop calibration format
 *   <root>/<session id>/audit.json        the audit report (canonical)
 *   <root>/<session id>/audit.html        the audit report to hand to a product team
 */
export const SESSION_FILE = 'session.json';

export function sessionDir(root: string, id: string): string {
  return join(root, id);
}

async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/** Saves the session atomically (a crash never leaves a half-written file). Returns the file path. */
export async function saveSession(dir: string, session: ReviewSession): Promise<string> {
  const file = join(dir, SESSION_FILE);
  await writeAtomic(file, JSON.stringify(ReviewSessionSchema.parse(session), null, 2) + '\n');
  return file;
}

/** True when `path` is a session folder or a session.json file. */
export function isSessionPath(path: string): boolean {
  if (!existsSync(path)) return false;
  if (statSync(path).isDirectory()) return existsSync(join(path, SESSION_FILE));
  return path.endsWith(SESSION_FILE);
}

/** Loads a session from its folder or its session.json. Returns the session and its folder. */
export async function loadSession(path: string): Promise<{ session: ReviewSession; dir: string }> {
  const file = existsSync(path) && statSync(path).isDirectory() ? join(path, SESSION_FILE) : path;
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf-8'));
  } catch (err) {
    throw new Error(`cannot read review session ${file}: ${(err as Error).message}`);
  }
  const parsed = ReviewSessionSchema.safeParse(data);
  if (!parsed.success) throw new Error(`${file} is not a Clear A11Y review session`);
  return { session: parsed.data, dir: dirname(file) };
}

export interface EarlierSessions {
  /** Sessions that share at least one page in scope with the new one, newest first. */
  sessions: ReviewSession[];
  /** Folders under the root with a session.json that could not be read (skipped). */
  unreadable: string[];
}

/**
 * Earlier review sessions of the same pages (#178): every `<root>/<id>/session.json` whose scope
 * shares a page with `session`, except `session` itself, newest first. Only the tester's own
 * folder is read; nothing leaves the machine. A missing root gives no sessions.
 */
export async function findEarlierSessions(
  root: string,
  session: Pick<ReviewSession, 'id' | 'scope'>,
): Promise<EarlierSessions> {
  const out: EarlierSessions = { sessions: [], unreadable: [] };
  let entries: string[];
  try {
    entries = (await readdir(root, { withFileTypes: true }))
      .filter((e) => e.isDirectory() && e.name !== session.id)
      .map((e) => e.name);
  } catch {
    return out;
  }
  const pages = new Set(session.scope.pages);
  for (const name of entries.sort()) {
    const dir = join(root, name);
    if (!existsSync(join(dir, SESSION_FILE))) continue;
    try {
      const { session: s } = await loadSession(dir);
      if (s.id !== session.id && s.scope.pages.some((p) => pages.has(p))) out.sessions.push(s);
    } catch {
      out.unreadable.push(dir);
    }
  }
  out.sessions.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return out;
}

export interface ReportSessions {
  /** Sessions of the scan, the most recently saved first, with their folders. */
  sessions: { session: ReviewSession; dir: string }[];
  /** Folders with a session.json that could not be read (skipped). */
  unreadable: string[];
}

/**
 * Review sessions of one scan (#177: ticket export reads their verdicts): every
 * `<root>/<id>/session.json`, in any of `roots`, whose source is the scan that finished at
 * `scan.finishedAt` with the same targets. Most recently saved first. Only the tester's own
 * folders are read; missing roots give no sessions.
 */
export async function findReportSessions(
  roots: readonly string[],
  scan: { finishedAt: string; targets: readonly string[] },
): Promise<ReportSessions> {
  const out: ReportSessions = { sessions: [], unreadable: [] };
  const targets = JSON.stringify([...scan.targets].sort());
  const seen = new Set<string>();
  for (const root of roots) {
    let entries: string[];
    try {
      entries = (await readdir(root, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
    } catch {
      continue;
    }
    for (const name of entries.sort()) {
      const dir = join(root, name);
      if (!existsSync(join(dir, SESSION_FILE))) continue;
      try {
        const { session } = await loadSession(dir);
        if (seen.has(session.id)) continue;
        if (session.source.scannedAt !== scan.finishedAt) continue;
        if (JSON.stringify([...session.source.targets].sort()) !== targets) continue;
        seen.add(session.id);
        out.sessions.push({ session, dir });
      } catch {
        out.unreadable.push(dir);
      }
    }
  }
  out.sessions.sort((a, b) =>
    a.session.updatedAt < b.session.updatedAt
      ? 1
      : a.session.updatedAt > b.session.updatedAt
        ? -1
        : 0,
  );
  return out;
}

export interface WrittenOutputs {
  session: string;
  calibration: string;
  auditJson: string;
  auditHtml: string;
}

/** Writes the session, its calibration answers and the audit report (JSON and HTML). */
export async function writeSessionOutputs(
  dir: string,
  session: ReviewSession,
  tool: { name: string; version: string },
  now = new Date(),
): Promise<WrittenOutputs> {
  const audit = buildAuditReport(session, tool, now);
  const out: WrittenOutputs = {
    session: await saveSession(dir, session),
    calibration: join(dir, 'calibration.json'),
    auditJson: join(dir, 'audit.json'),
    auditHtml: join(dir, 'audit.html'),
  };
  await writeAtomic(
    out.calibration,
    JSON.stringify(sessionCalibration(session, tool.version, now), null, 2) + '\n',
  );
  await writeAtomic(out.auditJson, JSON.stringify(audit, null, 2) + '\n');
  await writeAtomic(out.auditHtml, renderAuditHtml(audit));
  return out;
}

/** Default tester name: $CLEAR_A11Y_TESTER, else the operating system user name. */
export function defaultTester(env: Record<string, string | undefined> = process.env): string {
  const fromEnv = env['CLEAR_A11Y_TESTER']?.trim();
  if (fromEnv) return fromEnv;
  try {
    return userInfo().username || 'Tester';
  } catch {
    return 'Tester';
  }
}
