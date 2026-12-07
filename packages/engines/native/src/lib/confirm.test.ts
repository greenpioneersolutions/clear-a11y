import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import { confirmingPhrase, confirmNativeFindings, normalizeSpeech } from './confirm.js';

function finding(
  ruleId: string,
  over: {
    name?: string;
    selector?: string;
    confidence?: number;
    tier?: Tier;
    data?: Record<string, unknown>;
  } = {},
): Finding {
  const tier = over.tier ?? 'likely';
  return createFinding({
    ruleId,
    wcag: ['4.1.2'],
    tier,
    confidence: over.confidence ?? 0.7,
    engine: 'engine-native',
    page: { url: 'app://org.cleara11y.fixture/home', state: 'default', viewport: 'Pixel 8' },
    target: {
      selector: over.selector ?? `id=${ruleId.split('/')[1]}`,
      role: 'button',
      ...(over.name !== undefined ? { name: over.name } : {}),
    },
    evidence: {
      axTree: 'android.widget.Button role=button',
      ...(over.data ? { data: over.data } : {}),
    },
    message: 'Something is wrong.',
    ...(tier === 'needs-review' ? { question: 'Is it wrong?' } : {}),
  });
}

describe('normalizeSpeech', () => {
  it('lower-cases and turns punctuation and symbols into single spaces', () => {
    expect(normalizeSpeech('  Submit-Form, Button!  ')).toBe('submit form button');
    expect(normalizeSpeech('$4.99 — Buy')).toBe('4 99 buy');
    expect(normalizeSpeech(' ,. ')).toBe('');
  });
});

describe('confirmingPhrase', () => {
  it('confirms a missing label when TalkBack says "unlabeled" (either spelling)', () => {
    const f = finding('native/missing-label');
    expect(confirmingPhrase(f, ['Home', 'Unlabeled, button'])).toBe('Unlabeled, button');
    expect(confirmingPhrase(f, ['unlabelled button'])).toBe('unlabelled button');
    expect(confirmingPhrase(f, ['Labeled button', 'unlabeledness'])).toBeUndefined();
  });

  it('only uses "unlabeled" for missing-label findings', () => {
    expect(confirmingPhrase(finding('native/target-size'), ['Unlabeled, button'])).toBeUndefined();
  });

  it('confirms any finding whose target name TalkBack spoke, as whole words', () => {
    const f = finding('native/label-in-name', { name: 'Submit form' });
    expect(confirmingPhrase(f, ['Send', 'SUBMIT-FORM, Button'])).toBe('SUBMIT-FORM, Button');
    const on = finding('native/target-size', { name: 'On' });
    expect(confirmingPhrase(on, ['Button', 'Done'])).toBeUndefined();
    expect(confirmingPhrase(on, ['Notifications, on, switch'])).toBe('Notifications, on, switch');
  });

  it('cannot confirm a finding without a name by name', () => {
    expect(confirmingPhrase(finding('native/contrast'), ['Terms apply'])).toBeUndefined();
    expect(
      confirmingPhrase(finding('native/contrast', { name: '!!' }), ['Terms apply']),
    ).toBeUndefined();
  });
});

describe('confirmNativeFindings', () => {
  it('raises confidence by 0.1 and records TalkBack and the phrase', () => {
    const f = finding('native/missing-label', { data: { kind: 'icon' } });
    const [out] = confirmNativeFindings([f], ['Unlabeled, button']);
    expect(out?.confidence).toBeCloseTo(0.8, 10);
    expect(out?.evidence.data).toEqual({ kind: 'icon', confirmedBy: 'talkback' });
    expect(out?.evidence.announcement).toBe('Unlabeled, button');
    expect(out?.evidence.axTree).toBe(f.evidence.axTree);
    expect(out?.id).toBe(f.id);
    // The input is not mutated.
    expect(f.confidence).toBe(0.7);
    expect(f.evidence.data).toEqual({ kind: 'icon' });
  });

  it('never raises confidence above 1', () => {
    const [out] = confirmNativeFindings(
      [finding('native/label-in-name', { name: 'Send', confidence: 0.95 })],
      ['Send, button'],
    );
    expect(out?.confidence).toBe(1);
  });

  it('never changes a tier, and keeps the count and order', () => {
    const review = finding('native/duplicate-label', {
      name: 'More',
      tier: 'needs-review',
      confidence: 0.5,
    });
    const unconfirmed = finding('native/contrast', { name: 'Terms apply' });
    const missing = finding('native/missing-label');
    const out = confirmNativeFindings(
      [review, unconfirmed, missing],
      ['More, button', 'Unlabelled, button'],
    );
    expect(out).toHaveLength(3);
    expect(out.map((f) => f.ruleId)).toEqual([
      'native/duplicate-label',
      'native/contrast',
      'native/missing-label',
    ]);
    expect(out.map((f) => f.tier)).toEqual(['needs-review', 'likely', 'likely']);
    expect(out[0]?.confidence).toBeCloseTo(0.6, 10);
    expect(out[0]?.question).toBe('Is it wrong?');
    expect(out[1]).toBe(unconfirmed);
    expect(out[2]?.evidence.data?.['confirmedBy']).toBe('talkback');
  });

  it('returns the findings unchanged when TalkBack said nothing useful', () => {
    const findings = [
      finding('native/missing-label'),
      finding('native/label-in-name', { name: 'Send' }),
    ];
    expect(confirmNativeFindings(findings, [])).toEqual(findings);
    expect(confirmNativeFindings(findings, ['', '  ', '...'])).toEqual(findings);
    expect(confirmNativeFindings([], ['Unlabeled'])).toEqual([]);
  });

  it('does not raise confidence twice for a finding already confirmed', () => {
    const once = confirmNativeFindings([finding('native/missing-label')], ['Unlabeled']);
    const twice = confirmNativeFindings(once, ['Unlabeled']);
    expect(twice[0]?.confidence).toBe(once[0]?.confidence);
  });
});
