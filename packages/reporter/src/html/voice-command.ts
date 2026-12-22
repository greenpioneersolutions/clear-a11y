import type { Finding } from '@clear-a11y/core';
import { escapeHtml } from './escape.js';

/**
 * A control a voice command reached, as `voice/no-match` records it in
 * `evidence.data.reachedControls` and `voice/ambiguous-name` in `evidence.data.matchedControls`.
 */
export interface ReachedControl {
  selector: string;
  role?: string;
  /** Accessible name. Page text: untrusted. */
  name?: string;
}

/** What a voice control simulation tried for one finding, read from its evidence. */
export interface VoiceCommand {
  /** The command spoken, e.g. "click Search" or "show numbers". */
  said: string;
  /**
   * `voice/no-match`: the selectors of the controls the command reaches instead of this one.
   * Empty means nothing on the page answers to it.
   */
  reaches?: string[];
  /**
   * The role and accessible name of each control in `reaches`, when the evidence has them
   * (`evidence.data.reachedControls`, parallel to `reaches`).
   */
  reachedControls?: ReachedControl[];
  /**
   * `voice/ambiguous-name`: how many controls share the name, and the first of them. `controls`
   * gives the role and accessible name of each listed one, when the evidence has them
   * (`evidence.data.matchedControls`). `sameRoleRepeats` is false when only one of them is a
   * button and the rest are links, so saying the control type tells them apart.
   */
  matches?: {
    count: number;
    selectors: string[];
    controls?: ReachedControl[];
    sameRoleRepeats?: boolean;
  };
}

/** At most this many selectors are listed; the rest are counted. */
export const MAX_LISTED = 10;

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') ? (v as string[]) : undefined;

const nonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;

/** The well-formed entries of `evidence.data.reachedControls`; anything else is dropped. */
function reachedControlsOf(v: unknown): ReachedControl[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: ReachedControl[] = [];
  for (const item of v) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const selector = nonEmpty(rec['selector']);
    if (!selector) continue;
    const role = nonEmpty(rec['role']);
    const name = nonEmpty(rec['name']);
    out.push({ selector, ...(role ? { role } : {}), ...(name ? { name } : {}) });
  }
  return out;
}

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
  if (reaches) {
    out.reaches = reaches;
    const reached = reachedControlsOf(data['reachedControls']);
    if (reached?.length) out.reachedControls = reached;
  }
  const controls = strings(data['controls']);
  if (controls?.length) {
    const count = data['count'];
    const named = reachedControlsOf(data['matchedControls']);
    const sameRole = data['sameRoleRepeats'];
    out.matches = {
      count:
        typeof count === 'number' && Number.isInteger(count) && count >= controls.length
          ? count
          : controls.length,
      selectors: controls,
      ...(named?.length ? { controls: named } : {}),
      ...(typeof sameRole === 'boolean' ? { sameRoleRepeats: sameRole } : {}),
    };
  }
  return out;
}

/** The suggested accessible name a 2.5.3 finding carries (`evidence.data.suggestedName`). */
export const suggestedNameOf = (f: Finding): string | undefined =>
  nonEmpty(f.evidence.data?.['suggestedName']);

const selectorHtml = (selector: string): string => `<code>${escapeHtml(selector)}</code>`;

/**
 * How the report names a control: its role and accessible name followed by its selector
 * ("link “Email me offers and news” <code>#news</code>") when the evidence has both, otherwise
 * just its selector. Both are escaped: the name is page text.
 */
function controlHtml(selector: string, controls: readonly ReachedControl[] | undefined): string {
  const c = controls?.find((x) => x.selector === selector);
  return c?.role && c.name
    ? `${escapeHtml(c.role)} “${escapeHtml(c.name)}” ${selectorHtml(selector)}`
    : selectorHtml(selector);
}

function itemList(items: readonly string[], total: number): string {
  const shown = items.slice(0, MAX_LISTED);
  const more = total - shown.length;
  return (
    `<ul class="voice-reached">${shown.map((html) => `<li>${html}</li>`).join('')}` +
    `${more > 0 ? `<li>and ${more} more</li>` : ''}</ul>`
  );
}

/** What the command reached, as HTML for a fact's value, or undefined when the evidence doesn't say. */
export function reachedHtml(cmd: VoiceCommand): string | undefined {
  if (cmd.reaches) {
    const n = cmd.reaches.length;
    if (n === 0) return 'Nothing. No control on the page answers to this command.';
    const named = cmd.reaches.slice(0, MAX_LISTED).map((s) => controlHtml(s, cmd.reachedControls));
    if (n === 1) return `Another control instead of this one: ${named[0]}`;
    return `${n} other controls instead of this one:${itemList(named, n)}`;
  }
  if (cmd.matches) {
    const { count, selectors, controls, sameRoleRepeats } = cmd.matches;
    const named = selectors.slice(0, MAX_LISTED).map((s) => controlHtml(s, controls));
    const lead =
      sameRoleRepeats === false
        ? `${count} controls with the same name but different roles. Voice software that takes the control type with the name (“${escapeHtml(cmd.said)} button”) can tell them apart; elsewhere the user has to pick one by number:`
        : `${count} controls with the same name, so the user has to pick one by number:`;
    return `${lead}${itemList(named, count)}`;
  }
  return undefined;
}
