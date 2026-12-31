import { NEVER_PRESS_PHRASES, phraseMatcher } from '@clear-a11y/core';

/**
 * Words engine-at's probes refuse on top of the never-press list every engine shares
 * (`NEVER_PRESS_PHRASES` in `@clear-a11y/core`, #119). The probes press, type into and change
 * controls nobody chose for them, so they also stay off anything that sends, submits, orders,
 * subscribes, clears or cancels, even where the state explorer may press it.
 */
export const AT_EXTRA_UNSAFE_PHRASES: readonly string[] = [
  'clear',
  'cancel',
  'subscribe',
  'order',
  'send',
  'submit',
];

const UNSAFE = phraseMatcher([...NEVER_PRESS_PHRASES, ...AT_EXTRA_UNSAFE_PHRASES]);

/**
 * Names of controls a probe must never operate on a page it doesn't own: they may delete, buy,
 * send, sign out or change an account. Matched against the control's accessible name (and, for
 * fields, its label, name, id and placeholder). Inside the page it is sent as `.source`.
 */
export const UNSAFE_CONTROL_NAME: RegExp = UNSAFE.pattern;

/** Pure: true when a control with this name is safe for a probe to press, type into or change. */
export function isSafeToProbe(name: string): boolean {
  return !UNSAFE.test(name);
}

/**
 * The items the page picked with `UNSAFE_CONTROL_NAME` alone, read again in Node with
 * `isSafeToProbe`: the pattern can't see a word split by a zero-width character ("Del\u200bete")
 * or written in full-width letters, the word reader can. Pure.
 */
export function keepSafeToProbe<T extends { name: string }>(items: readonly T[]): T[] {
  return items.filter((item) => isSafeToProbe(item.name));
}
