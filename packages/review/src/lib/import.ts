import { z } from 'zod';
import { answerToVerdict } from './calibration.js';
import type { ReviewSession } from './schema.js';
import { applyVerdict } from './session.js';

/**
 * The file the HTML report's "Download answers (JSON)" button writes
 * (packages/reporter/src/html/client.ts). `answer` answers the finding's question: "yes" means the
 * element meets the criterion, "no" means it is a barrier; `null` means unanswered.
 */
export const ReportAnswersSchema = z.object({
  tool: z.literal('clear-a11y'),
  report: z.string().optional(),
  exportedAt: z.string().optional(),
  answers: z.array(
    z.object({
      findingId: z.string().min(1),
      ruleId: z.string().nullish(),
      url: z.string().nullish(),
      selector: z.string().nullish(),
      question: z.string().nullish(),
      answer: z.enum(['yes', 'no']).nullable(),
    }),
  ),
});
export type ReportAnswers = z.infer<typeof ReportAnswersSchema>;

export interface ImportSummary {
  imported: number;
  /** Unanswered entries (`answer: null`). */
  unanswered: number;
  /** Answers for findings that are not in this session (a different scan). */
  unknown: string[];
  /** Findings that already had a live verdict: live decisions are kept. */
  keptLive: number;
}

/**
 * Merges answers from the HTML report into a session. "no" becomes `confirmed`, "yes" becomes
 * `rejected`. A verdict the tester already gave on the live page wins over an imported answer.
 */
export function importReportAnswers(
  session: ReviewSession,
  input: unknown,
  now = new Date(),
): { session: ReviewSession; summary: ImportSummary } {
  const parsed = ReportAnswersSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(
      'not a Clear A11Y answers file (expected the JSON from "Download answers" in the HTML report)',
    );
  }
  const ids = new Set(session.findings.map((f) => f.id));
  const summary: ImportSummary = { imported: 0, unanswered: 0, unknown: [], keptLive: 0 };
  let next = session;
  for (const a of parsed.data.answers) {
    if (!a.answer) {
      summary.unanswered++;
      continue;
    }
    if (!ids.has(a.findingId)) {
      summary.unknown.push(a.findingId);
      continue;
    }
    if (next.verdicts[a.findingId]?.source === 'live') {
      summary.keptLive++;
      continue;
    }
    next = applyVerdict(next, {
      findingId: a.findingId,
      verdict: answerToVerdict(a.answer),
      source: 'import',
      now,
    });
    summary.imported++;
  }
  return { session: next, summary };
}
