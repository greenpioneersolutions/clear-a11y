/** Most words (as a screen reader says them: "aria-label" is two) in a finding's button label. */
export const SUMMARY_WORDS = 18;

/** Words a screen reader says for this text: punctuation and symbols separate words. */
const spokenWords = (s: string) => s.split(/[\s\p{P}\p{S}]+/u).filter(Boolean).length;

/**
 * Pure: the short label for a finding's show/hide button: the first sentence of its message,
 * cut after `SUMMARY_WORDS` spoken words. The full message is shown when the finding is opened,
 * so a screen reader doesn't read a whole paragraph every time it reaches the button.
 */
export function findingSummary(message: string): string {
  const text = message.replace(/\s+/g, ' ').trim();
  const first = text.split(/(?<=[.!?])\s+(?=["'“A-Z0-9])/)[0] ?? text;
  if (spokenWords(first) <= SUMMARY_WORDS) return first;
  const kept: string[] = [];
  for (const word of first.split(' ')) {
    if (spokenWords([...kept, word].join(' ')) > SUMMARY_WORDS) break;
    kept.push(word);
  }
  return `${kept.join(' ')}…`;
}
