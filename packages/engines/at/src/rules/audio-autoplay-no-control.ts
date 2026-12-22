import type { RuleMeta } from '@clear-a11y/core';
import type { MediaInfo } from './media-captions-missing.js';

export const audioAutoplayNoControlRule: RuleMeta = {
  id: 'at/audio-autoplay-no-control',
  engine: 'engine-at',
  wcag: ['1.4.2'],
  tier: 'likely',
  title: 'Autoplaying audio with no way to stop it',
  description:
    'An <audio> or <video> element starts playing sound on its own (autoplay, not muted) and the page offers no visible way to pause, stop or mute it: no native controls and no button that controls it. Screen reader users cannot hear their screen reader over it, and people with attention or sensory processing difficulties are distracted.',
  fix: 'Do not autoplay sound. If you must, start muted, or put a pause/mute button at the start of the page (aria-controls pointing at the player), or show the native controls.',
};

export interface AutoplayInput extends Pick<
  MediaInfo,
  'autoplay' | 'muted' | 'controls' | 'loop' | 'duration'
> {
  /** A visible button that controls the media (aria-controls) or is named pause/stop/mute/sound. */
  stopControl: boolean;
  /**
   * Seconds the page asks to play, when a media fragment (`#t=8,10`) on every source limits it
   * (`playedSeconds`). Undefined or null when nothing limits it: the whole media plays.
   */
  playedLength?: number | null;
}

/**
 * Pure analysis for at/audio-autoplay-no-control. 1.4.2 applies to sound that plays for more
 * than 3 seconds, so a known short clip that does not loop is not reported: a short file, or a
 * longer one whose media fragment plays 3 seconds or less (ACT 80f0bf, Passed Example 2). An
 * unknown length (media not loaded, no fragment end) is reported: the page asked for sound to
 * start by itself.
 */
export function detectAudioAutoplayNoControl(input: AutoplayInput): boolean {
  if (!input.autoplay || input.muted || input.controls || input.stopControl) return false;
  const length = input.playedLength ?? input.duration;
  if (length !== null && length <= 3 && !input.loop) return false;
  return true;
}

/** Longest media fragment read, in characters (page markup is untrusted input). */
export const MAX_FRAGMENT_LENGTH = 200;

/** The time range a media fragment asks for, in seconds; `end` is null when it plays to the end. */
export interface MediaTimeRange {
  start: number;
  end: number | null;
}

const isDigits = (s: string): boolean => {
  if (!s) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
};

/**
 * One Normal Play Time value in seconds: `10`, `10.5`, `1:05` (mm:ss) or `0:01:05.5` (hh:mm:ss),
 * minutes and seconds two digits under 60 (Media Fragments URI 1.0, section 4.2.1). Null for
 * anything else. Parsed by hand, so it stays linear on any input.
 */
function nptSeconds(text: string): number | null {
  const parts = text.split(':');
  if (parts.length > 3) return null;
  const last = parts[parts.length - 1] as string;
  const dot = last.indexOf('.');
  const whole = dot < 0 ? last : last.slice(0, dot);
  const fraction = dot < 0 ? '' : last.slice(dot + 1);
  if (!isDigits(whole) || (fraction !== '' && !isDigits(fraction))) return null;
  const seconds = Number(whole) + (fraction ? Number(`0.${fraction}`) : 0);
  if (!Number.isFinite(seconds)) return null;
  if (parts.length === 1) return seconds;
  const minutes = parts[parts.length - 2] as string;
  const hours = parts.length === 3 ? (parts[0] as string) : '0';
  if (whole.length !== 2 || seconds >= 60) return null;
  if (minutes.length !== 2 || !isDigits(minutes) || Number(minutes) >= 60) return null;
  if (!isDigits(hours)) return null;
  const total = Number(hours) * 3600 + Number(minutes) * 60 + seconds;
  return Number.isFinite(total) ? total : null;
}

/** The value of a `t=` dimension: `[npt:]start,end`, `[npt:]start` or `[npt:],end`. */
function timeRange(value: string): MediaTimeRange | null {
  const v = value.startsWith('npt:') ? value.slice(4) : value;
  const comma = v.indexOf(',');
  const startText = comma < 0 ? v : v.slice(0, comma);
  const endText = comma < 0 ? '' : v.slice(comma + 1);
  // "t=10," and "t=," name no time; "smpte:" and "clock:" times aren't read.
  if (comma >= 0 && endText === '') return null;
  if (startText === '' && endText === '') return null;
  const start = startText === '' ? 0 : nptSeconds(startText);
  const end = endText === '' ? null : nptSeconds(endText);
  if (start === null || (endText !== '' && end === null)) return null;
  if (end !== null && end <= start) return null;
  return { start, end };
}

const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/**
 * Pure: the time range a media URL's fragment asks the browser to play (`video.mp4#t=8,10`), or
 * null when it has none or it can't be read. Of several `t=` dimensions the last valid one counts,
 * as in browsers (Media Fragments URI 1.0). Reads at most `MAX_FRAGMENT_LENGTH` characters after
 * the `#`, without regular expressions.
 */
export function readMediaFragment(url: string): MediaTimeRange | null {
  const hash = url.indexOf('#');
  if (hash < 0) return null;
  const fragment = url.slice(hash + 1, hash + 1 + MAX_FRAGMENT_LENGTH);
  let range: MediaTimeRange | null = null;
  for (const pair of fragment.split('&')) {
    const eq = pair.indexOf('=');
    if (eq < 0 || decode(pair.slice(0, eq)) !== 't') continue;
    const value = decode(pair.slice(eq + 1));
    const parsed = value === null ? null : timeRange(value);
    if (parsed) range = parsed;
  }
  return range;
}

/**
 * Pure: how many seconds the media plays when a media fragment limits it, from the URL of each
 * source the browser may pick (`src`, or every `<source>`). The longest wins, since any of them
 * may be the one that plays. Null when there is no source, when any source has no time range, or
 * when a range runs to the end and the duration isn't known.
 */
export function playedSeconds(urls: readonly string[], duration: number | null): number | null {
  if (!urls.length) return null;
  let longest = 0;
  for (const url of urls) {
    const range = readMediaFragment(url);
    if (!range) return null;
    const end = range.end ?? duration;
    if (end === null) return null;
    const stop = duration !== null ? Math.min(end, duration) : end;
    longest = Math.max(longest, stop - range.start);
  }
  return Math.max(0, longest);
}
