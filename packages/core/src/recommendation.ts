import { z } from 'zod';
import type { Finding } from './finding.js';

/**
 * A recommendation an AI judge wrote for a finding (ADR 0011): better alt text, a label or a
 * message. Only present when the user turned on `ai.recommend`. Always marked `aiGenerated` so
 * every report can say so; it never changes the finding's tier.
 */
export const AiRecommendationSchema = z.object({
  /** The suggested text. Empty means "make it decorative" (alt=""). */
  text: z.string(),
  aiGenerated: z.literal(true),
  provider: z.string(),
  model: z.string().optional(),
  /** The judge that wrote it, e.g. "alt-text-set". */
  judge: z.string(),
});
export type AiRecommendation = z.infer<typeof AiRecommendationSchema>;

/** Where findings carry it: `evidence.data.recommendation`. */
export const RECOMMENDATION_KEY = 'recommendation';

/** The finding's AI recommendation, if it has a valid one. */
export function recommendationOf(finding: Pick<Finding, 'evidence'>): AiRecommendation | undefined {
  const parsed = AiRecommendationSchema.safeParse(finding.evidence.data?.[RECOMMENDATION_KEY]);
  return parsed.success ? parsed.data : undefined;
}

/** The recommendation as one marked line, e.g. for plain-text outputs. */
export function recommendationText(r: Pick<AiRecommendation, 'text'>): string {
  return r.text === ''
    ? 'AI-generated suggestion: make it decorative (alt="").'
    : `AI-generated suggestion: "${r.text}"${/[.!?]$/.test(r.text.trim()) ? '' : '.'}`;
}
