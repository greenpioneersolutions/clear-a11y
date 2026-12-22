import { TierSchema, type Finding } from '@clear-a11y/core';
import { z } from 'zod';
import { VerdictValueSchema, type ReviewSession, type Verdict } from './schema.js';
import { inScope } from './session.js';

/**
 * One calibration answer: what a person decided about one finding, kept on their machine so tier
 * thresholds can be tuned later. This is the format the desktop app stores (SQLite table
 * `calibration_answers`) and exports (`clear-a11y-calibration`, version 1).
 *
 * `answer` follows the needs-review question convention: every question is phrased so that
 * **"yes" means the element meets the criterion** (no barrier) and "no" means it is a barrier.
 * Findings without a question are treated as asking "does this element meet the criterion?".
 * `verdict` (added for live review, optional so older files still parse) says the same thing
 * without the question: `confirmed` = a real barrier, `rejected` = a false positive.
 */
export const CalibrationAnswerSchema = z.object({
  findingId: z.string().min(1),
  scanId: z.string(),
  ruleId: z.string().min(1),
  engine: z.string().min(1),
  wcag: z.array(z.string()),
  tierAtTime: TierSchema,
  confidence: z.number().min(0).max(1),
  answer: z.enum(['yes', 'no', 'skip']),
  verdict: VerdictValueSchema.optional(),
  note: z.string().optional(),
  /**
   * The instance key of the group decision this answer was copied from (#177), when the tester
   * judged another instance of the same problem and did not see this one. Lets tuning weigh such
   * answers apart from ones given on the element itself. Optional, so older files still parse.
   */
  appliedFromGroup: z.string().optional(),
  answeredAt: z.string(),
  appVersion: z.string(),
});
export type CalibrationAnswer = z.infer<typeof CalibrationAnswerSchema>;
export type CalibrationAnswerValue = CalibrationAnswer['answer'];

export const CALIBRATION_FORMAT = 'clear-a11y-calibration' as const;

export const CalibrationExportSchema = z.object({
  format: z.literal(CALIBRATION_FORMAT),
  version: z.literal(1),
  exportedAt: z.string(),
  appVersion: z.string(),
  answers: z.array(CalibrationAnswerSchema),
});
export type CalibrationExport = z.infer<typeof CalibrationExportSchema>;

/** confirmed (a barrier) -> "no", rejected (no barrier) -> "yes", skipped -> "skip". */
export function verdictToAnswer(verdict: Verdict['verdict']): CalibrationAnswerValue {
  return verdict === 'confirmed' ? 'no' : verdict === 'rejected' ? 'yes' : 'skip';
}

/** The reverse of `verdictToAnswer`. */
export function answerToVerdict(answer: CalibrationAnswerValue): Verdict['verdict'] {
  return answer === 'no' ? 'confirmed' : answer === 'yes' ? 'rejected' : 'skipped';
}

export function toCalibrationAnswer(
  finding: Finding,
  verdict: Verdict,
  scanId: string,
  appVersion: string,
): CalibrationAnswer {
  return CalibrationAnswerSchema.parse({
    findingId: finding.id,
    scanId,
    ruleId: finding.ruleId,
    engine: finding.engine,
    wcag: finding.wcag,
    tierAtTime: finding.tier,
    confidence: finding.confidence,
    answer: verdictToAnswer(verdict.verdict),
    verdict: verdict.verdict,
    ...(verdict.note ? { note: verdict.note } : {}),
    ...(verdict.group?.applied ? { appliedFromGroup: verdict.group.key } : {}),
    answeredAt: verdict.decidedAt,
    appVersion,
  });
}

/** The verdicts a session gave itself (not carried, #178) on in-scope findings, by finding id. */
function ownVerdicts(session: ReviewSession): Map<string, { finding: Finding; verdict: Verdict }> {
  const out = new Map<string, { finding: Finding; verdict: Verdict }>();
  for (const finding of inScope(session)) {
    const verdict = session.verdicts[finding.id];
    if (verdict && !verdict.carried) out.set(finding.id, { finding, verdict });
  }
  return out;
}

const sameVerdict = (a: Verdict, b: Verdict) =>
  a.verdict === b.verdict &&
  a.decidedAt === b.decidedAt &&
  (a.note ?? '') === (b.note ?? '') &&
  a.group?.key === b.group?.key &&
  a.group?.applied === b.group?.applied;

export interface CalibrationChanges {
  /** Answers to store: verdicts this session gave that are new or changed since `before`. */
  save: CalibrationAnswer[];
  /**
   * Answers stored for `before` that the session withdrew: a disagreeing spot-check, a new group
   * decision or a skipped representative removed a verdict copied from a group decision (#177).
   * Each is the answer as it was stored, so a store can drop exactly that row and keep any newer
   * answer given elsewhere for the same finding.
   */
  withdrawn: CalibrationAnswer[];
}

/**
 * What changed in a session's calibration answers between two saves, for a store that keeps one
 * answer per finding (the desktop app's `calibration_answers`). After applying it, the answers the
 * store holds for the session match `sessionCalibration(after)`: verdicts carried from an earlier
 * session (#178) are never stored again, and withdrawn verdicts are dropped. Pure.
 */
export function calibrationChanges(
  before: ReviewSession,
  after: ReviewSession,
  scanId: string,
  appVersion: string,
): CalibrationChanges {
  const was = ownVerdicts(before);
  const now = ownVerdicts(after);
  const save: CalibrationAnswer[] = [];
  for (const [id, { finding, verdict }] of now) {
    const old = was.get(id);
    if (!old || !sameVerdict(old.verdict, verdict)) {
      save.push(toCalibrationAnswer(finding, verdict, scanId, appVersion));
    }
  }
  const withdrawn: CalibrationAnswer[] = [];
  for (const [id, { finding, verdict }] of was) {
    if (!now.has(id)) withdrawn.push(toCalibrationAnswer(finding, verdict, scanId, appVersion));
  }
  return { save, withdrawn };
}

/**
 * Every verdict given in a session as a calibration export (scan id = the session id). Verdicts
 * carried from an earlier session (#178) are left out: they are in that session's export already,
 * and counting them again would weigh one decision twice.
 */
export function sessionCalibration(
  session: ReviewSession,
  appVersion: string,
  now = new Date(),
): CalibrationExport {
  const answers = inScope(session)
    .filter((f) => session.verdicts[f.id] && !session.verdicts[f.id]?.carried)
    .map((f) => toCalibrationAnswer(f, session.verdicts[f.id] as Verdict, session.id, appVersion));
  return {
    format: CALIBRATION_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    appVersion,
    answers,
  };
}
