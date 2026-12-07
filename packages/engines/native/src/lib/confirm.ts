import type { Finding } from '@clear-a11y/core';

/**
 * Pure: TalkBack confirming native findings (the ADR 0015 pattern). A real screen reader can only
 * raise confidence on an existing finding. It never creates, removes or re-tiers one: TalkBack
 * phrases things its own way, and a phrase it didn't say proves nothing. Spoken phrases are page
 * content: data only.
 */

export const CONFIRMED_BY = 'talkback';
/** How much a confirmation raises a finding's confidence (capped at 1). */
export const CONFIRM_BOOST = 0.1;

const UNLABELED = /\bunlabell?ed\b/i;

/** Lower case, punctuation and symbols as spaces, single spaces, trimmed. */
export function normalizeSpeech(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The phrase that confirms `f`, or undefined. */
export function confirmingPhrase(f: Finding, spoken: readonly string[]): string | undefined {
  if (f.ruleId === 'native/missing-label') {
    const unlabeled = spoken.find((p) => UNLABELED.test(p));
    if (unlabeled !== undefined) return unlabeled;
  }
  const name = normalizeSpeech(f.target.name ?? '');
  if (!name) return undefined;
  // Whole words: the name "on" is not confirmed by "button".
  return spoken.find((p) => ` ${normalizeSpeech(p)} `.includes(` ${name} `));
}

/**
 * Returns the same findings in the same order. Those TalkBack's speech confirms get
 * `confidence + 0.1` (at most 1), `evidence.data.confirmedBy: "talkback"` and the phrase as
 * `evidence.announcement`. A finding is confirmed when it is `native/missing-label` and TalkBack
 * said "unlabeled", or when TalkBack spoke the finding's target name.
 */
export function confirmNativeFindings(
  findings: readonly Finding[],
  spoken: readonly string[],
): Finding[] {
  const phrases = spoken.map((p) => p.trim()).filter((p) => normalizeSpeech(p) !== '');
  if (phrases.length === 0) return [...findings];
  return findings.map((f) => {
    // Confirming twice must not raise the confidence twice.
    if (f.evidence.data?.['confirmedBy'] === CONFIRMED_BY) return f;
    const phrase = confirmingPhrase(f, phrases);
    if (phrase === undefined) return f;
    return {
      ...f,
      confidence: Math.min(1, Math.round((f.confidence + CONFIRM_BOOST) * 1000) / 1000),
      evidence: {
        ...f.evidence,
        announcement: phrase,
        data: { ...f.evidence.data, confirmedBy: CONFIRMED_BY },
      },
    };
  });
}
