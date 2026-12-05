import { createFinding, type AiRecommendation, type Finding } from '@clear-a11y/core';
import { sampleFindings, sampleResult } from '../test/sample.js';
import { toHtml } from './html/to-html.js';
import { toSarif } from './sarif/to-sarif.js';
import { toText } from './text.js';

/** An alt-text-set finding as the AI engine writes it with `ai.recommend` on (ADR 0020). */
function recommended(text: string): Finding {
  const recommendation: AiRecommendation = {
    text,
    aiGenerated: true,
    provider: 'anthropic',
    model: 'claude-test',
    judge: 'alt-text-set',
  };
  return createFinding({
    ruleId: 'ai/alt-text-set',
    wcag: ['1.1.1'],
    tier: 'likely',
    confidence: 0.85,
    engine: 'ai-alt-text-set',
    page: { url: 'http://127.0.0.1:4173/ai/image-set-redundant.html' },
    target: { selector: '#photo-back', role: 'img', name: 'Waxed cotton jacket' },
    message: 'This image’s alt text repeats what another image on the page already says.',
    fix: `AI-generated suggestion: "${text}". Write alt text that works with the other images.`,
    evidence: { data: { verdict: 'fail', suggestion: text, recommendation } },
  });
}

describe('AI recommendations in reports (ADR 0020)', () => {
  const withRec = recommended('Back view, <showing> the storm flap');
  const decorative = recommended('');

  it('HTML shows a separate, labelled AI-generated suggestion, escaped', () => {
    const html = toHtml(sampleResult([withRec, decorative]));
    expect(html).toContain('<dt>AI-generated suggestion</dt>');
    expect(html).toContain('“Back view, &lt;showing&gt; the storm flap”');
    expect(html).toContain('Make it decorative: <code>alt=""</code>.');
    expect(html).toContain('Written by <code>anthropic</code> <code>claude-test</code>.');
    expect(html).toContain('it does not change the tier');
    expect(html).not.toContain('<showing>');
  });

  it('HTML has no suggestion block without a recommendation', () => {
    expect(toHtml(sampleResult(sampleFindings()))).not.toContain('AI-generated suggestion');
  });

  it('SARIF marks the suggestion as AI-generated and keeps the level from the tier', () => {
    const results = toSarif(sampleResult([withRec, decorative])).runs[0]!.results;
    expect(results[0]!.properties).toMatchObject({
      tier: 'likely',
      suggestion: 'Back view, <showing> the storm flap',
      aiGenerated: ['suggestion'],
    });
    expect(results[0]!.level).toBe('warning');
    expect(results[1]!.properties).toMatchObject({ suggestion: '', aiGenerated: ['suggestion'] });
    const plain = toSarif(sampleResult(sampleFindings())).runs[0]!.results;
    expect(plain.every((r) => !('aiGenerated' in (r.properties ?? {})))).toBe(true);
  });

  it('text output carries the marked suggestion in the fix line', () => {
    expect(toText(sampleResult([withRec]))).toContain('AI-generated suggestion: "Back view');
  });
});
