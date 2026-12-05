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

/** True when every part appears in the spoken log, each after the previous one. */
export function spokenInOrder(log: readonly string[], parts: readonly string[]): boolean {
  const text = ` ${norm(log.join(' '))} `;
  let from = 0;
  for (const part of parts) {
    const p = norm(part);
    const at = text.indexOf(` ${p} `, from);
    if (at < 0) return false;
    from = at + p.length + 1;
  }
  return parts.length > 0;
}

/**
 * Returns the same findings; those the real screen reader confirmed get a higher confidence and
 * `evidence.data.confirmedBy`. Never adds, removes or re-tiers a finding.
 */
export function confirmFindings(
  findings: readonly Finding[],
  log: readonly string[],
  reader: SupportedScreenReader,
): Finding[] {
  return findings.map((f) => {
    const parts = expectedSpeech(f);
    if (!parts || !spokenInOrder(log, parts)) return f;
    return {
      ...f,
      confidence: confirmWithScreenReader(f.confidence, true),
      evidence: { ...f.evidence, data: { ...f.evidence.data, confirmedBy: reader } },
    };
  });
}
