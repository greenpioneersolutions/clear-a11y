/**
 * Pure: a real screen reader (VoiceOver or NVDA through Guidepup) confirming what the virtual
 * screen reader found. A real reader can only raise confidence on an existing finding. It never
 * creates a finding, removes one or changes a tier: real readers phrase things differently, and
 * a phrase it didn't say proves nothing.
 */
import type { Finding } from '@clear-a11y/core';
import { confirmWithScreenReader, type SupportedScreenReader } from './guidepup.js';
import { spokenText } from './spoken.js';
import { VIRTUAL_SOURCE } from './virtual-checks.js';

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Words a real screen reader must say, in this order, for a virtual finding to be confirmed. */
export function expectedSpeech(f: Finding): string[] | undefined {
  const data = f.evidence.data ?? {};
  if (data['source'] !== VIRTUAL_SOURCE) return undefined;
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  let parts: string[] = [];
  switch (f.ruleId) {
    case 'at/reading-order':
      // The DOM order the virtual reader spoke; the page shows another order.
      parts = strings(data['spokenOrder']).map(spokenText);
      break;
    case 'at/announcement-order':
      parts = [strings(data['spokenParts']).join(' ')];
      break;
    case 'at/announcement-redundant': {
      const said = (f.evidence.announcement ?? '').split(' / ').map(spokenText);
      if (data['kind'] === 'verbose') parts = [(said[0] ?? '').split(/\s+/).slice(0, 8).join(' ')];
      else parts = said;
      break;
    }
    default:
      // Heading and landmark navigation need the reader's navigation keys, not a linear read.
      return undefined;
  }
  parts = parts.map(norm).filter((p) => p.length >= 2);
  return parts.length ? parts : undefined;
}

/**
 * Most lines and characters kept of what the real screen reader said for a confirmed finding
 * (`evidence.data.confirmedSpeech`): the same limits as the virtual screen reader's reading stored
 * with a logged issue (review `MAX_ANNOUNCEMENT_LINES` and `MAX_ANNOUNCEMENT_CHARS`, #391).
 */
export const MAX_CONFIRMED_SPEECH_LINES = 20;
export const MAX_CONFIRMED_SPEECH_CHARS = 3000;
/** Longest phrase kept, characters; a longer one ends with "…". */
const MAX_CONFIRMED_PHRASE = 300;

/**
 * Where every part appears in the spoken log, each after the previous one (whole words, case and
 * punctuation ignored). Returns the indexes of the log phrases the matched words came from, in log
 * order, or undefined when a part was not said in order (or there are no parts).
 */
export function matchSpoken(
  log: readonly string[],
  parts: readonly string[],
): number[] | undefined {
  // The log as one normalized text, remembering where each phrase starts and ends in it.
  const spans: { start: number; end: number; index: number }[] = [];
  let text = ' ';
  log.forEach((phrase, index) => {
    const n = norm(phrase);
    if (!n) return;
    if (spans.length) text += ' ';
    spans.push({ start: text.length, end: text.length + n.length, index });
    text += n;
  });
  text += ' ';
  const used = new Set<number>();
  let from = 0;
  for (const part of parts) {
    const p = norm(part);
    const at = text.indexOf(` ${p} `, from);
    if (at < 0) return undefined;
    const start = at + 1;
    const end = start + p.length;
    for (const s of spans) if (s.start < end && s.end > start) used.add(s.index);
    from = at + p.length + 1;
  }
  return parts.length ? [...used].sort((a, b) => a - b) : undefined;
}

/** True when every part appears in the spoken log, each after the previous one. */
export function spokenInOrder(log: readonly string[], parts: readonly string[]): boolean {
  return matchSpoken(log, parts) !== undefined;
}

/**
 * What the real screen reader said, as plain text: the log phrases at `indexes`, one per line,
 * whitespace collapsed, each cut to 300 characters, and the whole cut to
 * `MAX_CONFIRMED_SPEECH_LINES` lines and `MAX_CONFIRMED_SPEECH_CHARS` characters with a last line
 * saying how many phrases were left out. Undefined when nothing is left. Pure.
 */
export function confirmedSpeech(
  log: readonly string[],
  indexes: readonly number[],
): string | undefined {
  const lines = indexes
    .map((i) =>
      (log[i] ?? '')
        .slice(0, MAX_CONFIRMED_PHRASE * 4)
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .map((l) => (l.length > MAX_CONFIRMED_PHRASE ? `${l.slice(0, MAX_CONFIRMED_PHRASE - 1)}…` : l));
  if (!lines.length) return undefined;
  const kept: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (
      kept.length >= MAX_CONFIRMED_SPEECH_LINES ||
      size + line.length + 1 > MAX_CONFIRMED_SPEECH_CHARS
    )
      break;
    kept.push(line);
    size += line.length + 1;
  }
  const cut = lines.length - kept.length;
  return cut > 0
    ? `${kept.join('\n')}\n… (${cut} more ${cut === 1 ? 'phrase' : 'phrases'})`
    : kept.join('\n');
}

/**
 * Returns the same findings; those the real screen reader confirmed get a higher confidence,
 * `evidence.data.confirmedBy` (the reader) and `evidence.data.confirmedSpeech` (the phrases it
 * said that hold the matched words, clipped; see `confirmedSpeech`). Never adds, removes or
 * re-tiers a finding.
 */
export function confirmFindings(
  findings: readonly Finding[],
  log: readonly string[],
  reader: SupportedScreenReader,
): Finding[] {
  return findings.map((f) => {
    const parts = expectedSpeech(f);
    const matched = parts ? matchSpoken(log, parts) : undefined;
    if (!matched) return f;
    const said = confirmedSpeech(log, matched);
    return {
      ...f,
      confidence: confirmWithScreenReader(f.confidence, true),
      evidence: {
        ...f.evidence,
        data: {
          ...f.evidence.data,
          confirmedBy: reader,
          ...(said ? { confirmedSpeech: said } : {}),
        },
      },
    };
  });
}
