import {
  FIXED_STATUSES,
  instanceKey,
  stableHash,
  type Finding,
  type FocusStop,
  type RetestSummary,
} from '@clear-a11y/core';
import { reviewGroups } from './queue.js';
import type {
  CarryRecord,
  EarlierVerdict,
  GroupDecision,
  ReviewSession,
  Verdict,
  VerdictValue,
} from './schema.js';
import { inScope } from './session.js';

/**
 * Carrying verdicts forward (#178): when a review starts from a new scan or a retest of pages a
 * tester already reviewed, a verdict whose question has not changed is filled in from the earlier
 * session, so nobody answers the same question twice.
 *
 * A verdict is carried only when the finding has the same id (rule, selector, page, state and
 * viewport), the same instance key (`instanceKey` in `@clear-a11y/core`) and the same evidence:
 * the parts of the finding the question depends on (`evidenceFingerprint`). When any of them
 * changed, the question is asked again and the earlier verdict is shown for context.
 *
 * Trust rules, the same as for group verdicts (groups.ts):
 * - A verdict never changes a finding (ADR 0019): a carried verdict never makes a finding a
 *   `violation`, and never changes a retest status (ADR 0016).
 * - Only the latest earlier verdict on a finding counts. A skip is not a decision, so it is never
 *   carried, and a latest skip stops an older verdict from being carried.
 * - A verdict already in the new session (resumed, imported) is never replaced.
 * - A verdict that an earlier group decision applied keeps `group.applied`, so a new group
 *   decision for the same problem, or a disagreeing spot-check, replaces it.
 * - Carried verdicts are marked (`Verdict.carried`), are left out of review time, calibration
 *   answers (they were counted in the session that gave them) and the per-item average, and can be
 *   re-opened (`reopenCarried`).
 *
 * Group decisions are carried too (#177): when the new session has a group of findings that share
 * an instance key, and the latest earlier decision for that key answered for all its instances
 * (`all` or `spot-check`, not overruled), the new session gets the same decision, marked
 * `GroupDecision.carried`, and its instances that have no verdict get the answer, marked
 * `carried.fromGroup`. So a problem judged once stays judged on new pages and in new scans. Rules:
 * - The answer is carried only while what the tester judged still holds: not when the earlier
 *   representative is in the new scan with changed evidence, not when a later verdict on it differs
 *   (a skip included), and never onto a verdict already in the session.
 * - Instances whose own evidence changed since an earlier verdict are not filled in: they become
 *   the carried decision's spot-checks, so they are asked, and one that disagrees withdraws the
 *   carried answer from every instance (the spot-check rule in groups.ts).
 * - The tester can undo a carried decision (`reopenCarriedGroup`): every carried verdict of the
 *   group is re-opened and the group is asked again from its representative.
 * - `carryVerdicts(..., { groups: false })` carries verdicts on the same findings only.
 */

/** Bumped when the fingerprint rules change, so fingerprints from different versions never match. */
export const EVIDENCE_FINGERPRINT_VERSION = 1 as const;

/**
 * The parts of a finding a question depends on:
 * - `target`: the element's role and accessible name,
 * - `html`: its HTML (`evidence.html`), whitespace collapsed,
 * - `text`: the finding's message and question (they quote names and measured values),
 * - `measured`: the measured values (`evidence.data`: contrast ratios, sizes, counts),
 * - `announcement`: what a screen reader announced,
 * - `axTree`: the accessibility tree snippet,
 * - `focus`: the focus path where it bears on the finding: backward jumps (with the stop before
 *   each) and the target's own stop. Positions and the rest of the page's path are left out, so a
 *   control added elsewhere on the page does not re-open every keyboard question.
 * - `screenshot`: the crop's content hash. Compared only when both scans took one (screenshots can
 *   be turned off), so it is not part of `EvidenceFingerprint.key`.
 */
export const EVIDENCE_PARTS = [
  'target',
  'html',
  'text',
  'measured',
  'announcement',
  'axTree',
  'focus',
  'screenshot',
] as const;
export type EvidencePart = (typeof EVIDENCE_PARTS)[number];

export interface EvidenceFingerprint {
  /** Hash of every part but the screenshot. */
  key: string;
  /** A short hash per part the finding has. */
  parts: Partial<Record<EvidencePart, string>>;
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** JSON with object keys sorted at every level, so key order never changes the hash. */
export function canonicalJson(value: unknown): string {
  const seen = new WeakSet<object>();
  const sort = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (seen.has(v)) return '[circular]';
    seen.add(v);
    if (Array.isArray(v)) return v.map(sort);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = sort((v as Record<string, unknown>)[k]);
    return out;
  };
  return JSON.stringify(sort(value)) ?? '';
}

/**
 * The content hash of a screenshot crop: the hash the file sink puts in the file name
 * (`artifacts/<name>-<8 hex>.png`), else a hash of the whole value (a data URI).
 */
export function screenshotHash(screenshot: string): string {
  const m = /-([0-9a-f]{8})\.[a-z0-9]{1,5}$/i.exec(screenshot.slice(-32));
  return m ? (m[1] as string).toLowerCase() : stableHash(screenshot);
}

const stopText = (s: FocusStop) =>
  [s.selector, s.name ?? '', s.role ?? '', s.backward ? 'back' : ''].join('\u0001');

/** The focus stops that bear on the finding: backward jumps, the stop before each, and the target. */
function focusPart(f: Finding): string | undefined {
  const path = f.evidence.focusPath ?? [];
  if (!path.length) return undefined;
  const keep = new Set<number>();
  path.forEach((s, i) => {
    if (s.backward) {
      keep.add(i);
      if (i > 0) keep.add(i - 1);
    }
    if (s.selector === f.target.selector) keep.add(i);
  });
  const stops = path.filter((_, i) => keep.has(i)).map(stopText);
  return stops.length ? stops.join('\u0002') : undefined;
}

/** The evidence fingerprint of a finding. Pure. */
export function evidenceFingerprint(f: Finding): EvidenceFingerprint {
  const raw: Partial<Record<EvidencePart, string>> = {};
  const role = f.target.role?.trim().toLowerCase() ?? '';
  const name = collapse(f.target.name ?? '');
  if (role || name) raw.target = `${role}\u0001${name}`;
  if (f.evidence.html) raw.html = collapse(f.evidence.html);
  raw.text = `${collapse(f.message)}\u0001${collapse(f.question ?? '')}`;
  if (f.evidence.data && Object.keys(f.evidence.data).length) {
    raw.measured = canonicalJson(f.evidence.data);
  }
  if (f.evidence.announcement) raw.announcement = collapse(f.evidence.announcement);
  if (f.evidence.axTree) raw.axTree = collapse(f.evidence.axTree);
  const focus = focusPart(f);
  if (focus) raw.focus = focus;
  const parts: Partial<Record<EvidencePart, string>> = {};
  for (const p of EVIDENCE_PARTS) {
    const value = raw[p];
    if (value !== undefined) parts[p] = stableHash(`${p}\u0000${value}`);
  }
  if (f.evidence.screenshot) parts.screenshot = screenshotHash(f.evidence.screenshot);
  const keyed = EVIDENCE_PARTS.filter((p) => p !== 'screenshot').map((p) => parts[p] ?? '-');
  return {
    key: stableHash([`ev${EVIDENCE_FINGERPRINT_VERSION}`, ...keyed].join('\u0000')),
    parts,
  };
}

/**
 * The reuse key of a finding: its stable id, its instance key and its evidence fingerprint. Two
 * findings with the same reuse key ask the same question about the same thing. Pure.
 */
export function reuseKey(f: Finding): string {
  return `${f.id}:${instanceKey(f)}:${evidenceFingerprint(f).key}`;
}

/** What differs between two findings with the same id: `instance` and evidence parts. Pure. */
export function evidenceChanges(before: Finding, after: Finding): string[] {
  const changed: string[] = [];
  if (instanceKey(before) !== instanceKey(after)) changed.push('instance');
  const a = evidenceFingerprint(before).parts;
  const b = evidenceFingerprint(after).parts;
  for (const p of EVIDENCE_PARTS) {
    if (p === 'screenshot') {
      if (a.screenshot && b.screenshot && a.screenshot !== b.screenshot) changed.push(p);
    } else if (a[p] !== b[p]) changed.push(p);
  }
  return changed;
}

const CHANGE_WORDS: Record<string, string> = {
  instance: 'the element’s structure or source location',
  target: 'the accessible name or role',
  html: 'the HTML',
  text: 'the message or question',
  measured: 'the measured values',
  announcement: 'the announcement',
  axTree: 'the accessibility tree',
  focus: 'the focus path',
  screenshot: 'the screenshot',
};

/** "the HTML and the accessible name or role", for the tester. */
export function describeChanges(changed: readonly string[]): string {
  const words = changed.map((c) => CHANGE_WORDS[c] ?? c);
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export interface CarryOptions {
  now?: Date;
  /**
   * The retest summary of the scan under review, when it is a retest. A previous finding that
   * retest proved fixed never gets a carried verdict (it is not in the new findings anyway: this
   * only guards a hand-edited report).
   */
  retest?: Pick<RetestSummary, 'items'>;
  /**
   * `false`: carry no group decisions (#177), only verdicts on the same findings, as before.
   * Default true.
   */
  groups?: boolean;
}

export interface CarrySummary {
  /** Verdicts filled in from earlier sessions. */
  carried: number;
  /** Findings asked again because the evidence changed. */
  askedAgain: number;
  /** Earlier sessions read. */
  read: number;
  /** Earlier sessions that gave a carried or earlier verdict, newest first. */
  sessions: CarryRecord['sessions'];
  /** Group decisions carried from earlier sessions (#177). */
  groups: number;
  /** Verdicts those decisions filled in, on instances without a verdict of their own. */
  groupApplied: number;
}

interface Candidate {
  session: ReviewSession;
  verdict: Verdict;
  finding: Finding;
}

/** Latest first: by decision time, then by the session's last update. */
const newer = (a: Candidate, b: Candidate) =>
  a.verdict.decidedAt > b.verdict.decidedAt ||
  (a.verdict.decidedAt === b.verdict.decidedAt && a.session.updatedAt > b.session.updatedAt);

/** The latest earlier verdict on each finding id, with the finding as that session saw it. */
function latestVerdicts(earlier: readonly ReviewSession[], self: string): Map<string, Candidate> {
  const latest = new Map<string, Candidate>();
  for (const s of earlier) {
    if (s.id === self) continue;
    const findings = new Map(s.findings.map((f) => [f.id, f]));
    for (const [id, verdict] of Object.entries(s.verdicts)) {
      const finding = findings.get(id);
      if (!finding) continue;
      const c = { session: s, verdict, finding };
      const known = latest.get(id);
      if (!known || newer(c, known)) latest.set(id, c);
    }
  }
  return latest;
}

interface DecisionCandidate {
  session: ReviewSession;
  decision: GroupDecision;
}

/** The latest earlier group decision for each instance key. */
function latestDecisions(
  earlier: readonly ReviewSession[],
  self: string,
): Map<string, DecisionCandidate> {
  const latest = new Map<string, DecisionCandidate>();
  for (const s of earlier) {
    if (s.id === self) continue;
    for (const decision of Object.values(s.groups ?? {})) {
      const known = latest.get(decision.key);
      if (
        !known ||
        decision.decidedAt > known.decision.decidedAt ||
        (decision.decidedAt === known.decision.decidedAt && s.updatedAt > known.session.updatedAt)
      ) {
        latest.set(decision.key, { session: s, decision });
      }
    }
  }
  return latest;
}

/** Who gave a verdict first: the session it was carried from, else the one it is in. */
const origin = (c: Candidate) => ({
  session: c.verdict.carried?.session ?? c.session.id,
  tester: c.verdict.carried?.tester ?? c.session.tester,
});

/**
 * Fills in verdicts from earlier review sessions of the same pages, as described at the top of
 * this file, and records the earlier verdicts it did not carry. Returns the updated session (the
 * input is not changed). Pure.
 */
export function carryVerdicts(
  session: ReviewSession,
  earlier: readonly ReviewSession[],
  options: CarryOptions = {},
): { session: ReviewSession; summary: CarrySummary } {
  const now = (options.now ?? new Date()).toISOString();
  const read = earlier.filter((s) => s.id !== session.id).length;
  const latest = latestVerdicts(earlier, session.id);
  const fixed = new Set(
    (options.retest?.items ?? [])
      .filter((i) => FIXED_STATUSES.includes(i.status))
      .map((i) => i.previous.id),
  );
  const verdicts = { ...session.verdicts };
  const earlierVerdicts: Record<string, EarlierVerdict> = { ...session.carry?.earlier };
  const used = new Map<string, ReviewSession>();
  /** Findings asked again in this run because their evidence changed. */
  const asked = new Set<string>();
  let carried = 0;
  let askedAgain = 0;
  for (const f of inScope(session)) {
    if (verdicts[f.id] || fixed.has(f.id)) continue;
    const c = latest.get(f.id);
    if (!c || c.verdict.verdict === 'skipped') continue;
    const from = origin(c);
    const changed = evidenceChanges(c.finding, f);
    used.set(c.session.id, c.session);
    if (changed.length) {
      earlierVerdicts[f.id] = {
        verdict: c.verdict.verdict,
        ...(c.verdict.note ? { note: c.verdict.note } : {}),
        decidedAt: c.verdict.decidedAt,
        ...from,
        changed,
      };
      asked.add(f.id);
      askedAgain++;
      continue;
    }
    const applied = c.verdict.group?.applied === true;
    verdicts[f.id] = {
      findingId: f.id,
      verdict: c.verdict.verdict,
      ...(c.verdict.note ? { note: c.verdict.note } : {}),
      decidedAt: c.verdict.decidedAt,
      timeSpentMs: 0,
      source: c.verdict.source,
      ...(applied ? { group: { key: instanceKey(f), applied: true } } : {}),
      carried: {
        ...from,
        carriedAt: now,
        ...(c.verdict.carried?.fromGroup ? { fromGroup: true } : {}),
      },
    };
    carried++;
  }

  // Group decisions (#177): the same problem, answered for all its instances in an earlier review.
  let groups = session.groups;
  let groupsCarried = 0;
  let groupApplied = 0;
  if (options.groups !== false) {
    const decisions = latestDecisions(earlier, session.id);
    for (const g of reviewGroups({ ...session, verdicts })) {
      if (groups && Object.hasOwn(groups, g.key)) continue;
      const c = decisions.get(g.key);
      if (!c || c.decision.mode === 'one-by-one' || c.decision.overruledBy) continue;
      const d = c.decision;
      const members = g.findings.filter((f) => !fixed.has(f.id));
      // What the tester judged must still hold: the representative, when it is in this scan, has
      // the same evidence, and no later verdict on it says otherwise (a later skip included).
      const before = c.session.findings.find((f) => f.id === d.representative);
      const repHere = members.find((f) => f.id === d.representative);
      if (repHere && before && evidenceChanges(before, repHere).length) continue;
      const later = latest.get(d.representative);
      if (later && later.verdict.decidedAt > d.decidedAt && later.verdict.verdict !== d.verdict) {
        continue;
      }
      // Instances whose own evidence changed since an earlier verdict are asked: as spot-checks.
      const checks = members.filter((f) => !verdicts[f.id] && asked.has(f.id)).map((f) => f.id);
      const rep = repHere ?? members.find((f) => !checks.includes(f.id));
      if (!rep) continue;
      const rv = verdicts[rep.id];
      if (rv && rv.verdict !== d.verdict) continue;
      const from = d.carried
        ? { session: d.carried.session, tester: d.carried.tester }
        : { session: c.session.id, tester: c.session.tester };
      const note = d.note?.trim();
      let filled = 0;
      for (const f of members) {
        if (verdicts[f.id] || checks.includes(f.id)) continue;
        verdicts[f.id] = {
          findingId: f.id,
          verdict: d.verdict,
          ...(note ? { note } : {}),
          decidedAt: d.decidedAt,
          timeSpentMs: 0,
          source: 'live',
          group: { key: g.key, applied: true },
          carried: { ...from, carriedAt: now, fromGroup: true },
        };
        filled++;
      }
      const decision: GroupDecision = {
        key: g.key,
        ruleId: d.ruleId,
        representative: rep.id,
        verdict: d.verdict,
        ...(note ? { note } : {}),
        mode: checks.length ? 'spot-check' : 'all',
        members: [rep.id, ...members.filter((f) => f.id !== rep.id).map((f) => f.id)],
        spotChecks: checks,
        decidedAt: d.decidedAt,
        carried: { ...from, carriedAt: now },
      };
      groups = { ...groups, [g.key]: decision };
      used.set(c.session.id, c.session);
      groupsCarried++;
      groupApplied += filled;
    }
  }

  const sessions = [...used.values()]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .map((s) => ({ id: s.id, tester: s.tester, createdAt: s.createdAt }));
  const counts = { carried, askedAgain, read, sessions, groups: groupsCarried, groupApplied };
  if (!carried && !askedAgain && !groupsCarried) return { session, summary: counts };
  const known = session.carry?.sessions ?? [];
  const carry: CarryRecord = {
    at: now,
    sessions: [...known, ...sessions.filter((s) => !known.some((k) => k.id === s.id))],
    earlier: earlierVerdicts,
  };
  return {
    session: { ...session, updatedAt: now, verdicts, ...(groups ? { groups } : {}), carry },
    summary: counts,
  };
}

/**
 * Re-opens carried verdicts so they are asked again: all of them, or those of `findingIds`. Each
 * one is kept as an earlier verdict for context. Verdicts given in this session are never touched.
 * A carried group decision (#177) that covered a re-opened verdict is dropped, so its group is
 * asked again from its representative. Returns the updated session and how many were re-opened.
 * Pure.
 */
export function reopenCarried(
  session: ReviewSession,
  findingIds?: readonly string[],
  now = new Date(),
): { session: ReviewSession; reopened: number } {
  const only = findingIds ? new Set(findingIds) : undefined;
  const verdicts: ReviewSession['verdicts'] = {};
  const earlier: Record<string, EarlierVerdict> = { ...session.carry?.earlier };
  let reopened = 0;
  const reopenedIds = new Set<string>();
  for (const [id, v] of Object.entries(session.verdicts)) {
    if (!v.carried || (only && !only.has(id)) || v.verdict === 'skipped') {
      verdicts[id] = v;
      continue;
    }
    reopenedIds.add(id);
    earlier[id] = {
      verdict: v.verdict,
      ...(v.note ? { note: v.note } : {}),
      decidedAt: v.decidedAt,
      session: v.carried.session,
      tester: v.carried.tester,
      changed: [],
      reopened: true,
    };
    reopened++;
  }
  if (!reopened) return { session, reopened };
  const groups = session.groups
    ? Object.fromEntries(
        Object.entries(session.groups).filter(
          ([, d]) => !(d.carried && d.members.some((id) => reopenedIds.has(id))),
        ),
      )
    : undefined;
  return {
    session: {
      ...session,
      updatedAt: now.toISOString(),
      verdicts,
      ...(groups ? { groups } : {}),
      carry: {
        at: session.carry?.at ?? now.toISOString(),
        sessions: session.carry?.sessions ?? [],
        earlier,
      },
    },
    reopened,
  };
}

/**
 * Undoes a carried group decision (#177): re-opens every carried verdict of the group (the ones
 * the decision filled in, and the representative's own when it was carried) and drops the
 * decision, so the group is asked again from its representative. Verdicts given in this session
 * are never touched. Does nothing when the group's decision was not carried. Pure.
 */
export function reopenCarriedGroup(
  session: ReviewSession,
  key: string,
  now = new Date(),
): { session: ReviewSession; reopened: number } {
  const d = session.groups && Object.hasOwn(session.groups, key) ? session.groups[key] : undefined;
  if (!d?.carried) return { session, reopened: 0 };
  const members = new Set(d.members);
  const ids = Object.values(session.verdicts)
    .filter((v) => v.carried && (members.has(v.findingId) || v.group?.key === key))
    .map((v) => v.findingId);
  const out = reopenCarried(session, ids, now);
  const { [key]: _dropped, ...groups } = out.session.groups ?? {};
  return {
    session: { ...out.session, updatedAt: now.toISOString(), groups },
    reopened: out.reopened,
  };
}

const VERDICT_WORD: Record<VerdictValue, string> = {
  confirmed: 'Agreed',
  rejected: 'Disagreed',
  skipped: 'Skipped',
};

const day = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : iso);

/** "Carried from the review by Sam on 2026-12-04: nothing it depends on has changed." */
export function describeCarried(v: Verdict): string | undefined {
  if (!v.carried) return undefined;
  if (v.carried.fromGroup) {
    return `${VERDICT_WORD[v.verdict]}, carried from a group answer in the review by ${v.carried.tester} on ${day(v.decidedAt)} (session ${v.carried.session}): it was given for every instance of this problem.`;
  }
  return `${VERDICT_WORD[v.verdict]}, carried from the review by ${v.carried.tester} on ${day(v.decidedAt)} (session ${v.carried.session}): nothing it depends on has changed.`;
}

/** "Earlier verdict by Sam on 2026-12-04: Agreed. Asked again because the HTML changed." */
export function describeEarlier(e: EarlierVerdict): string {
  const why = e.reopened
    ? 'You re-opened it.'
    : `Asked again because ${describeChanges(e.changed) || 'the evidence'} changed.`;
  const note = e.note ? ` Note: ${e.note}` : '';
  return `Earlier verdict by ${e.tester} on ${day(e.decidedAt)}: ${VERDICT_WORD[e.verdict]}. ${why}${note}`;
}

/** Carried verdicts of in-scope findings. */
export function carriedCount(session: ReviewSession): number {
  return inScope(session).filter((f) => session.verdicts[f.id]?.carried).length;
}

/** Carried verdicts of in-scope findings that a carried group decision filled in (#177). */
export function carriedFromGroupCount(session: ReviewSession): number {
  return inScope(session).filter((f) => session.verdicts[f.id]?.carried?.fromGroup).length;
}
