/**
 * How the voice-control persona's speech is understood. A small copy of the command resolution
 * in @clear-a11y/engine-voice (`speech.ts`): engines never import each other, and the persona
 * engine lives in this package. Keep the two in step.
 */

export type VoiceCommand =
  { kind: 'click'; phrase: string } | { kind: 'number'; n: number } | { kind: 'show-numbers' };

/** Parses "click Pay now", "show numbers", "click 3", "choose 3" or "3". Undefined when not understood. */
export function parseVoiceCommand(text: string): VoiceCommand | undefined {
  const t = text.replace(/\s+/g, ' ').trim();
  if (/^show numbers$/i.test(t)) return { kind: 'show-numbers' };
  const num = /^(?:(?:click|tap|choose|pick|press) )?(\d{1,3})$/i.exec(t);
  if (num) return { kind: 'number', n: Number(num[1]) };
  const click = /^(?:click|tap|press) (.+)$/i.exec(t);
  if (click && /[\p{L}\p{N}]/u.test(click[1]!)) return { kind: 'click', phrase: click[1]! };
  return undefined;
}

export const normalizeSpeech = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const RANK = { exact: 0, prefix: 1, contains: 2 } as const;

function kindOf(phrase: string, name: string): keyof typeof RANK | undefined {
  const p = normalizeSpeech(phrase);
  const n = normalizeSpeech(name);
  if (!p || !n) return undefined;
  if (p === n) return 'exact';
  if (n.startsWith(`${p} `)) return 'prefix';
  return ` ${n} `.includes(` ${p} `) ? 'contains' : undefined;
}

/**
 * The controls "click <phrase>" reaches: every control whose accessible name matches as well as
 * the best one (an exact name beats one that starts with the words, which beats one that
 * contains them). One means it is activated; several mean numbered choices.
 */
export function resolveSpoken<T extends { name: string }>(
  phrase: string,
  targets: readonly T[],
): T[] {
  let best: keyof typeof RANK | undefined;
  let out: T[] = [];
  for (const t of targets) {
    const k = kindOf(phrase, t.name);
    if (!k) continue;
    if (!best || RANK[k] < RANK[best]) {
      best = k;
      out = [t];
    } else if (k === best) out.push(t);
  }
  return out;
}
