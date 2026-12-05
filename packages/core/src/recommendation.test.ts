import { createFinding } from './finding.js';
import { recommendationOf, recommendationText, type AiRecommendation } from './recommendation.js';

const rec: AiRecommendation = {
  text: 'Front view of the jacket',
  aiGenerated: true,
  provider: 'anthropic',
  model: 'claude-x',
  judge: 'alt-text-set',
};
const finding = (data: Record<string, unknown> | undefined) =>
  createFinding({
    ruleId: 'ai/alt-text-set',
    wcag: ['1.1.1'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'ai-alt-text-set',
    page: { url: 'http://127.0.0.1/a.html' },
    target: { selector: '#front' },
    message: 'm',
    ...(data ? { evidence: { data } } : {}),
  });

describe('AI recommendations (ADR 0020)', () => {
  it('reads a well-formed recommendation and ignores anything else', () => {
    expect(recommendationOf(finding({ recommendation: rec }))).toEqual(rec);
    expect(recommendationOf(finding(undefined))).toBeUndefined();
    expect(recommendationOf(finding({ suggestion: 'x' }))).toBeUndefined();
    // aiGenerated must be literally true: a recommendation is never presented as our own advice.
    expect(
      recommendationOf(finding({ recommendation: { ...rec, aiGenerated: false } })),
    ).toBeUndefined();
  });

  it('labels the text as AI-generated, with "" meaning decorative', () => {
    expect(recommendationText(rec)).toBe('AI-generated suggestion: "Front view of the jacket".');
    expect(recommendationText({ text: 'Describe the team.' })).toBe(
      'AI-generated suggestion: "Describe the team."',
    );
    expect(recommendationText({ text: '' })).toBe(
      'AI-generated suggestion: make it decorative (alt="").',
    );
  });
});
