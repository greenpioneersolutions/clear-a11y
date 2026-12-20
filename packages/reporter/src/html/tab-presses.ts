import type { Finding } from '@clear-a11y/core';

/**
 * Key presses from the top of the page to the content, as engine-keyboard records them on 2.4.1
 * findings (`evidence.data.tabPresses`, #206): Tab presses without a skip link, and Tab and Enter
 * presses through the skip links it followed.
 */
export interface TabPresses {
  withoutSkip: number;
  /** Null when no skip link was followed. */
  withSkip: number | null;
  enter: number;
}

const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;

/** The finding's key-press counts, when its evidence has well-formed ones. Pure. */
export function tabPressesOf(f: Pick<Finding, 'evidence'>): TabPresses | undefined {
  const raw = f.evidence.data?.['tabPresses'];
  if (typeof raw !== 'object' || raw === null) return undefined;
  const rec = raw as Record<string, unknown>;
  const withoutSkip = count(rec['withoutSkip']);
  if (withoutSkip === undefined) return undefined;
  const withSkip = rec['withSkip'] === null ? null : count(rec['withSkip']);
  if (withSkip === undefined) return undefined;
  return { withoutSkip, withSkip, enter: count(rec['enter']) ?? 0 };
}

const presses = (n: number, key: string) => `${n} ${key} press${n === 1 ? '' : 'es'}`;

/** "12 Tab presses without the skip link; 3 Tab presses and 1 Enter press with it." Pure. */
export function tabPressesText(p: TabPresses): string {
  const without = `${presses(p.withoutSkip, 'Tab')} from the top of the page to the content`;
  if (p.withSkip === null) return `${without}. No skip link to shorten it.`;
  const enter = p.enter > 0 ? ` and ${presses(p.enter, 'Enter')}` : '';
  return `${without} without the skip link; ${presses(p.withSkip, 'Tab')}${enter} with it.`;
}
