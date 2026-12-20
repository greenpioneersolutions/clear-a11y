import type { Finding } from '@clear-a11y/core';
import { escapeHtml } from './escape.js';

/** What a voice control simulation tried for one finding, read from its evidence. */
export interface VoiceCommand {
  /** The command spoken, e.g. "click Search" or "show numbers". */
  said: string;
  /**
   * `voice/no-match`: the selectors of the controls the command reaches instead of this one.
   * Empty means nothing on the page answers to it.
   */
  reaches?: string[];
  /** `voice/ambiguous-name`: how many controls share the name, and the first of them. */
  matches?: { count: number; selectors: string[] };
}

/** At most this many selectors are listed; the rest are counted. */
export const MAX_LISTED = 10;

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') ? (v as string[]) : undefined;

const nonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;

/**
 * True when engine-voice made the finding, or when the runner merged a voice rule into it
 * (ADR 0005: the kept finding lists the dropped rule ids in `evidence.data.alsoReportedBy`).
 */
export function fromVoice(f: Finding): boolean {
  if (f.engine === 'engine-voice') return true;
  const also = strings(f.evidence.data?.['alsoReportedBy']) ?? [];
  return also.some((id) => id.startsWith('voice/'));
}

/**
 * The spoken command a voice finding tested, and what it reached. engine-voice puts the command in
 * `evidence.data.command` and `evidence.announcement`. A merged finding keeps `data.command`
 * (data is merged key by key) and takes `announcement` from the voice finding when it has none of
 * its own: none of the rules voice findings merge with (`static/label-content-name-mismatch`,
 * `at/label-in-name`, `at/role-missing`) sets one.
 */
export function voiceCommandOf(f: Finding): VoiceCommand | undefined {
  if (!fromVoice(f)) return undefined;
  const data = f.evidence.data ?? {};
  const said = nonEmpty(data['command']) ?? nonEmpty(f.evidence.announcement);
  if (!said) return undefined;
  const out: VoiceCommand = { said };
  const reaches = strings(data['reaches']);
  if (reaches) out.reaches = reaches;
  const controls = strings(data['controls']);
  if (controls?.length) {
    const count = data['count'];
    out.matches = {
      count:
        typeof count === 'number' && Number.isInteger(count) && count >= controls.length
          ? count
          : controls.length,
      selectors: controls,
    };
  }
  return out;
}

/** The suggested accessible name a 2.5.3 finding carries (`evidence.data.suggestedName`). */
export const suggestedNameOf = (f: Finding): string | undefined =>
  nonEmpty(f.evidence.data?.['suggestedName']);

function selectorList(selectors: readonly string[], total: number): string {
  const shown = selectors.slice(0, MAX_LISTED);
  const more = total - shown.length;
  return (
    `<ul class="voice-reached">${shown.map((s) => `<li><code>${escapeHtml(s)}</code></li>`).join('')}` +
    `${more > 0 ? `<li>and ${more} more</li>` : ''}</ul>`
  );
}

/** What the command reached, as HTML for a fact's value, or undefined when the evidence doesn't say. */
export function reachedHtml(cmd: VoiceCommand): string | undefined {
  if (cmd.reaches) {
    const n = cmd.reaches.length;
    if (n === 0) return 'Nothing. No control on the page answers to this command.';
    if (n === 1)
      return `Another control instead of this one: <code>${escapeHtml(cmd.reaches[0])}</code>`;
    return `${n} other controls instead of this one:${selectorList(cmd.reaches, n)}`;
  }
  if (cmd.matches) {
    const { count, selectors } = cmd.matches;
    return `${count} controls with the same name, so the user has to pick one by number:${selectorList(selectors, count)}`;
  }
  return undefined;
}
