import { NEVER_PRESS_PHRASES, phraseMatcher, type RuleMeta, type Tier } from '@clear-a11y/core';

export const motionWithoutPauseRule: RuleMeta = {
  id: 'visual/motion-without-pause',
  engine: 'engine-visual',
  wcag: ['2.2.2'],
  tier: 'likely',
  title: 'Moving content without a pause control',
  description:
    'Content starts moving, scrolling, blinking or updating on its own, keeps going for more than five seconds next to other content, and there is no control to pause, stop or hide it. People with attention or reading difficulties are distracted from the rest of the page, and people who read slowly or use magnification cannot finish reading what moves away.',
  fix: 'Add a visible Pause (or Stop, or Hide) button next to the moving content that really stops it, or stop the motion on its own within five seconds. Honouring `prefers-reduced-motion` is good, but it does not replace a control on the page.',
};

/** Something on the page that moves or changes on its own, measured in the page. */
export interface MotionEntry {
  /** Per-sample id. */
  id: number;
  /** Ids of other entries that contain this element. */
  ancestors: number[];
  selector: string;
  /** `animation`: CSS animation or Web Animation; `mutation`: script-driven changes (timers, rAF). */
  source: 'animation' | 'mutation';
  /** Animation: runs forever. */
  infinite: boolean;
  /** Animation: active duration in ms (null when infinite). */
  activeMs: number | null;
  /** Mutation: groups of changes separated by quiet time. */
  bursts: number;
  /** Mutation: number of changes and time between the first and last, in ms. */
  mutations: number;
  spanMs: number;
  /** Inside a carousel, slider, slideshow, ticker or marquee. */
  inCarousel: boolean;
  width: number;
  height: number;
  /** A loading indicator: progressbar, aria-busy, or a spinner/loader by name. */
  progressLike: boolean;
  /** Characters of visible text on the page outside this element. */
  otherText: number;
}

/** Content smaller than this (both sides, CSS px) is a dot or caret, not content to read. */
const MIN_SIDE = 16;
/** Some other content must be on the page for "presented in parallel with other content". */
const MIN_OTHER_TEXT = 20;
/** "More than five seconds" (SC 2.2.2). */
const FIVE_SECONDS = 5_000;

/**
 * Pure: does this entry move or update on its own for more than five seconds, in parallel with
 * other content? Animations must run forever or longer than 5 s. Script changes must repeat
 * within the observation window (two separate bursts, or continuous changes for most of the
 * window); a single change inside a carousel counts, because carousels rotate repeatedly.
 * Loading indicators are exempt (Understanding 2.2.2: essential while loading).
 */
export function isMovingContent(entry: MotionEntry, observeMs: number): boolean {
  if (entry.progressLike) return false;
  if (entry.width < MIN_SIDE && entry.height < MIN_SIDE) return false;
  if (entry.otherText < MIN_OTHER_TEXT) return false;
  if (entry.source === 'animation') {
    return entry.infinite || (entry.activeMs ?? 0) > FIVE_SECONDS;
  }
  return (
    entry.bursts >= 2 ||
    (entry.bursts >= 1 && entry.inCarousel) ||
    (entry.mutations >= 10 && entry.spanMs >= observeMs * 0.6)
  );
}

export type PauseControlState =
  /** No pause, stop or hide control found. */
  | 'none'
  /** A control was found and activating it stopped or hid the content. */
  | 'works'
  /** A control was found, but the content kept moving after activating it (or it couldn't be activated). */
  | 'unverified';

export interface MotionVerdictInput {
  control: PauseControlState;
  /** The motion also stops when the user asks the system for reduced motion. */
  stopsWithReducedMotion: boolean;
}

/**
 * Pure verdict for visual/motion-without-pause. A working control is a pass. A control that may
 * not work is `needs-review`. Without a control, motion that only `prefers-reduced-motion` stops
 * is `needs-review` (WCAG lists no technique that accepts the media query alone as the
 * mechanism, but it does help the people affected); otherwise `likely`.
 */
export function motionVerdict(input: MotionVerdictInput): Tier | null {
  if (input.control === 'works') return null;
  if (input.control === 'unverified') return 'needs-review';
  return input.stopsWithReducedMotion ? 'needs-review' : 'likely';
}

/** Name of a control that pauses, stops or hides motion. */
export const PAUSE_CONTROL_NAME =
  /\b(pause|stop|freeze|hide|close|dismiss|turn off|switch off|disable)\b|\b(play|autoplay|animation|motion)\b.*\b(on|off)\b/i;

/** Pure: does an accessible name read like a pause, stop or hide control? */
export function isPauseControlName(name: string): boolean {
  return PAUSE_CONTROL_NAME.test(name.replace(/\s+/g, ' ').trim());
}

/**
 * Name of a control anywhere on the page that may pause, stop or hide the moving content, when
 * none is in its closest containers: "Pause all animations", "Stop the carousel", and (W3C ACT
 * rule efbfc7) a page-level button for auto-updating content such as "Pause changes", "Stop
 * updates" or "Hide changing content", or a bare "Pause" or "Stop". "Close" or "Hide details"
 * elsewhere on the page say nothing about the motion, so they don't count here.
 */
export const PAGE_PAUSE_CONTROL_NAME =
  /^(pause|stop|freeze)( all)?$|\b(pause|stop|turn off|switch off|disable|reduce)\b.{0,30}\b(animation|motion|movement|autoplay|carousel|slideshow|ticker)|^(pause|stop|freeze|hide)\b.{0,30}\b(changes|changing|updates|updating|moving|scrolling)\b/i;

/** Longest name read for `PAGE_PAUSE_CONTROL_NAME`: a control's name, not a paragraph. */
const MAX_CONTROL_NAME = 200;

/** Pure: does a control's name read like a page-wide pause, stop or hide control? */
export function isPagePauseControlName(name: string): boolean {
  const n = name.replace(/\s+/g, ' ').trim();
  return n.length <= MAX_CONTROL_NAME && PAGE_PAUSE_CONTROL_NAME.test(n);
}

/**
 * Pure: the moving content to report. When nested elements both qualify (a ticker and its
 * wrapper), only the innermost is kept, so one moving thing gives one finding.
 */
export function pickMoving(entries: readonly MotionEntry[], observeMs: number): MotionEntry[] {
  const moving = entries.filter((e) => isMovingContent(e, observeMs));
  const containsAnother = new Set(moving.flatMap((e) => e.ancestors));
  const seen = new Set<string>();
  return moving.filter((e) => {
    if (containsAnother.has(e.id) || seen.has(e.selector)) return false;
    seen.add(e.selector);
    return true;
  });
}

/*
 * Controls the first look doesn't find (W3C ACT efbfc7 passed examples 4 and 5): a field that
 * sets how often the content updates (SC 2.2.2 also accepts "control the frequency of the
 * update" for auto-updating content), and a pause control behind a same-page opener such as a
 * "Settings" disclosure. The names only choose what to try; the engine sets the field or opens the
 * panel and presses the control, then watches again. Only a measured stop or slow-down clears
 * the finding.
 */

/** A control the page offers that may lead to a pause, stop, hide or frequency setting. */
export interface FallbackControl {
  selector: string;
  /** Accessible name as read in the page (label, `aria-label`, text or `value`). */
  name: string;
  kind: 'button' | 'field';
  /** Field type, for `kind: 'field'`. */
  fieldType?: 'select' | 'number' | 'range' | 'text';
  /** Current value, for fields. */
  value?: string;
  /** `min` and `max` of a number or range field, when set. */
  min?: number | null;
  max?: number | null;
  /** Options of a `<select>`. */
  options?: { value: string; label: string }[];
  /** Buttons near a field (sharing a container up to three levels up), closest first. */
  nearButtons?: { selector: string; name: string }[];
  /** Levels from the moving content up to the container it shares with this control. */
  distance: number;
  /** Declares that it opens something: `aria-expanded`, `aria-controls`, `aria-haspopup`, `<summary>`. */
  expands: boolean;
}

/** One thing to try, on a fresh load of the page. */
export type FallbackTrial =
  | { kind: 'frequency'; field: string; name: string; value: string; apply: string | null }
  | { kind: 'opener'; opener: string; name: string };

/** What to do with the controls an opener revealed. */
export type RevealedAction =
  | { kind: 'pause'; selector: string; name: string }
  | { kind: 'frequency'; field: string; name: string; value: string; apply: string | null };

/** At most this many fallback trials per page: each one reloads the page and watches again. */
export const MAX_FALLBACK_TRIALS = 3;

/**
 * Words the motion check's fallback refuses on top of the never-press list every engine shares
 * (`NEVER_PRESS_PHRASES` in `@clear-a11y/core`, #119): it presses controls nobody chose for it
 * while it looks for a pause setting, so it also stays off anything that clears, cancels, orders,
 * submits, sends, posts, publishes, bids, books, confirms, subscribes, downloads, uploads, shares,
 * prints or reports.
 */
export const VISUAL_EXTRA_UNSAFE_PHRASES: readonly string[] = [
  'clear',
  'cancel',
  'order',
  'submit',
  'send',
  'post',
  'publish',
  'bid',
  'book',
  'confirm',
  'subscribe',
  'download',
  'upload',
  'share',
  'print',
  'report',
];

const UNSAFE = phraseMatcher([...NEVER_PRESS_PHRASES, ...VISUAL_EXTRA_UNSAFE_PHRASES]);

/** Names of controls a scan must never press: they delete, send, pay or sign out. */
export const DESTRUCTIVE_CONTROL_NAME: RegExp = UNSAFE.pattern;

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Pure: does a control's name hold a word the motion fallback never presses? */
const namesUnsafe = (n: string): boolean => UNSAFE.test(n);

/** Pure: does a control's name read like it deletes, sends, pays or signs out? Long names count. */
export function isDestructiveControlName(name: string): boolean {
  const n = norm(name);
  return n.length > MAX_CONTROL_NAME || namesUnsafe(n);
}

/** Name of a field that sets how often content updates, or how fast it moves. */
export const FREQUENCY_FIELD_NAME =
  /\b(frequency|interval|how often|speed|delay|refresh rate|update rate|(update|refresh|rotate|change|advance)s? every)\b/i;

/** Pure: does a field's name read like a setting for how often content updates? */
export function isFrequencyFieldName(name: string): boolean {
  const n = norm(name);
  return n.length <= MAX_CONTROL_NAME && FREQUENCY_FIELD_NAME.test(n);
}

/** Name of the button that applies a frequency field ("Change frequency", "Apply", "Set"). */
export const FREQUENCY_APPLY_NAME =
  /^(apply|set|save|ok|go|update|change)\b|\b(frequency|interval|speed|delay|rate)\b/i;

/** Pure: does a button next to a frequency field read like it applies the setting? */
export function isFrequencyApplyName(name: string): boolean {
  const n = norm(name);
  return n.length <= MAX_CONTROL_NAME && FREQUENCY_APPLY_NAME.test(n) && !namesUnsafe(n);
}

/** Name of a same-page opener that may hold motion controls ("Settings", "Control changes"). */
export const CONTROL_PANEL_OPENER_NAME =
  /\b(settings|preferences|options|controls?|playback|motion|animations?|accessibility|display|customi[sz]e)\b/i;

/**
 * Pure: does a button's name read like it opens a panel of settings or controls? Pause-like
 * names were tried already, and destructive ones are never pressed.
 */
export function isControlPanelOpenerName(name: string): boolean {
  const n = norm(name);
  return (
    n.length <= MAX_CONTROL_NAME &&
    CONTROL_PANEL_OPENER_NAME.test(n) &&
    !PAGE_PAUSE_CONTROL_NAME.test(n) &&
    !namesUnsafe(n)
  );
}

/** A switch or checkbox for the motion itself ("Autoplay", "Live updates", "Animations"). */
const MOTION_TOGGLE_NAME =
  /^(auto-?play|auto-?updates?|auto-?refresh|auto-?rotate|live updates|animations?|motion)( on| off)?$/i;

/** Pure: does a control an opener revealed read like it pauses, stops or hides the motion? */
export function isRevealedPauseControlName(name: string): boolean {
  const n = norm(name);
  return (
    n.length <= MAX_CONTROL_NAME &&
    (PAGE_PAUSE_CONTROL_NAME.test(n) || MOTION_TOGGLE_NAME.test(n)) &&
    !namesUnsafe(n)
  );
}

const UNIT_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

/** Pure: the unit a word names (ms, s, m, h), or null. */
function unitOf(word: string): string | null {
  const w = word.toLowerCase();
  if (w === 'ms' || w.startsWith('millisecond')) return 'ms';
  if (w === 's' || w === 'sec' || w === 'secs' || w.startsWith('second')) return 's';
  if (w === 'm' || w === 'min' || w === 'mins' || w.startsWith('minute')) return 'm';
  if (w === 'h' || w === 'hr' || w === 'hrs' || w.startsWith('hour')) return 'h';
  return null;
}

/**
 * Pure: the duration a label states, in ms ("10 seconds", "Every 2 s", "1 minute", "every
 * second"), or null. Parsed word by word, no regex over the whole label; labels longer than a
 * control name are not read.
 */
export function durationMs(label: string): number | null {
  const n = norm(label);
  if (n.length > MAX_CONTROL_NAME) return null;
  const words = n.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? '';
    // "10s", "500ms": number and unit in one word.
    let digits = 0;
    while (digits < w.length && digits < 7 && /[0-9.]/.test(w[digits] ?? '')) digits++;
    if (digits > 0) {
      const value = Number(w.slice(0, digits));
      const unit =
        unitOf(w.slice(digits).replace(/[^a-z]/gi, '')) ??
        unitOf((words[i + 1] ?? '').replace(/[^a-z]/gi, ''));
      if (Number.isFinite(value) && unit) return value * (UNIT_MS[unit] ?? 0);
      continue;
    }
    // "every second", "each minute".
    if (/^(every|each|per)$/i.test(w)) {
      const unit = unitOf((words[i + 1] ?? '').replace(/[^a-z]/gi, ''));
      if (unit) return UNIT_MS[unit] ?? null;
    }
  }
  return null;
}

/** An option that stops the updates outright. */
const OFF_OPTION = /^(never|off|paused?|stop(ped)?|none|manual(ly)?|don'?t (update|refresh))\b/i;
/** A field whose value is a time between updates (bigger is slower). */
const INTERVAL_WORDS =
  /\b(seconds?|secs?|ms|milliseconds?|minutes?|mins?|hours?|interval|delay|every|between)\b/i;
/** A field whose value is a speed or rate (smaller is slower). */
const RATE_WORDS = /\b(speed|rate|per (second|minute|hour)|times)\b/i;

/**
 * Pure: the values to try in a frequency field, slowest first, at most two. A `<select>`: an
 * option that stops the updates ("Never", "Off"), then the option with the longest stated
 * duration (or one named "slow"). A text, number or range field: the largest value for an
 * interval ("seconds between updates"), the smallest for a speed or rate, and both when the name
 * doesn't say which.
 */
export function frequencyTrialValues(field: FallbackControl): string[] {
  const out: string[] = [];
  if (field.fieldType === 'select') {
    const options = (field.options ?? []).filter((o) => o.value !== field.value);
    const off = options.find((o) => OFF_OPTION.test(norm(o.label)));
    if (off) out.push(off.value);
    let longest: { value: string; ms: number } | null = null;
    for (const o of options) {
      const ms = durationMs(o.label);
      if (ms !== null && (!longest || ms > longest.ms)) longest = { value: o.value, ms };
    }
    const slow = longest?.value ?? options.find((o) => /\bslow(est|er)?\b/i.test(o.label))?.value;
    if (slow !== undefined && !out.includes(slow)) out.push(slow);
    return out.slice(0, 2);
  }
  const name = norm(field.name);
  const unit = INTERVAL_WORDS.test(name)
    ? /\b(ms|milliseconds?)\b/i.test(name)
      ? 'ms'
      : /\b(minutes?|mins?)\b/i.test(name)
        ? 'm'
        : /\b(hours?)\b/i.test(name)
          ? 'h'
          : 's'
    : null;
  const finite = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v);
  const high = finite(field.max)
    ? String(field.max)
    : unit === 'ms'
      ? '60000'
      : unit === 'm' || unit === 'h'
        ? '10'
        : '60';
  const low = finite(field.min) ? String(field.min) : '0';
  if (unit && !RATE_WORDS.test(name)) out.push(high);
  else if (RATE_WORDS.test(name) && !unit) out.push(low);
  else out.push(high, low);
  return out.filter((v) => v !== field.value).slice(0, 2);
}

/** Pure: the button that applies a frequency field, or null when changing the field is enough. */
function applyButton(field: FallbackControl): string | null {
  return field.nearButtons?.find((b) => isFrequencyApplyName(b.name))?.selector ?? null;
}

/** Pure: frequency trials for the fields among `controls`, closest field first. */
function frequencyTrials(controls: readonly FallbackControl[]): FallbackTrial[] {
  return controls
    .filter((c) => c.kind === 'field' && isFrequencyFieldName(c.name))
    .sort((a, b) => a.distance - b.distance)
    .flatMap((f) =>
      frequencyTrialValues(f).map((value): FallbackTrial => ({
        kind: 'frequency',
        field: f.selector,
        name: f.name,
        value,
        apply: applyButton(f),
      })),
    );
}

/**
 * Pure: what to try, in order, when no visible pause control worked: frequency fields first
 * (closest to the moving content first, slowest value first), then same-page openers (closest
 * first; those that declare they open something win a tie). At most `max` trials.
 */
export function planFallbackTrials(
  controls: readonly FallbackControl[],
  max = MAX_FALLBACK_TRIALS,
): FallbackTrial[] {
  const openers = controls
    .filter((c) => c.kind === 'button' && isControlPanelOpenerName(c.name))
    .sort((a, b) => a.distance - b.distance || Number(b.expands) - Number(a.expands))
    .map((c): FallbackTrial => ({ kind: 'opener', opener: c.selector, name: c.name }));
  return [...frequencyTrials(controls), ...openers].slice(0, Math.max(0, max));
}

/**
 * Pure: what to press among the controls an opener revealed: a pause, stop or hide control
 * (closest first), else the slowest value of a frequency field. Null when it revealed neither.
 */
export function pickRevealedAction(revealed: readonly FallbackControl[]): RevealedAction | null {
  const pause = revealed
    .filter((c) => c.kind === 'button' && isRevealedPauseControlName(c.name))
    .sort((a, b) => a.distance - b.distance)[0];
  if (pause) return { kind: 'pause', selector: pause.selector, name: pause.name };
  const freq = frequencyTrials(revealed)[0];
  return freq && freq.kind === 'frequency' ? { ...freq } : null;
}

/** One look at how often something changed: separate bursts of changes in a window. */
export interface UpdateRate {
  bursts: number;
  observeMs: number;
}

/**
 * Pure: did the content update at most half as often after the change? Needs at least two
 * bursts before, so one late change can't pass for a rate.
 */
export function updateRateLowered(before: UpdateRate, after: UpdateRate): boolean {
  if (before.bursts < 2 || before.observeMs <= 0 || after.observeMs <= 0) return false;
  return after.bursts / after.observeMs <= before.bursts / before.observeMs / 2;
}
