/**
 * keyboard/focus-removed, one finding per cause (#196): stops whose focus is removed by the same
 * handler are one cause, so a page that repeats one `onfocus="blur()"` on many links (W3C BAD
 * before/home) gets one finding that lists them all, instead of one finding per link and a
 * per-rule cap that leaves the page view partial. Same idea as one finding per shared focus style
 * (#192 item 4, docs/decisions/2026-12-20-focus-visible-style-groups-and-widgets.md).
 */

/** One dropped stop, in walk order, and what removes its focus. */
export interface CausedStop {
  selector: string;
  /** `focusRemovedCauses` key: the inline focus handler or the `onfocus` property's source. */
  cause: string | null;
  /**
   * What else must match for two stops to share a finding (its WCAG list and message), for
   * example whether the element is a control. Stops with different variants are never folded.
   */
  variant: string;
}

/** One finding: the first stop with a cause, and the later stops folded into it. */
export interface SameCauseGroup {
  /** Index of the stop the finding is on (the first of the group in walk order). */
  lead: number;
  /** Indexes of the later stops with the same cause and variant, in walk order. */
  others: number[];
}

/**
 * Groups dropped stops by cause: stops that share a known cause and variant are one group on the
 * first of them; a stop whose cause is unknown (null, such as a listener added with
 * `addEventListener`, which the page can't read back) is a group of its own. Groups come in walk
 * order of their first stop, so the first stop keeps the finding (and finding id) it had before
 * grouping. Pure; exported for tests.
 */
export function groupSameCause(stops: readonly CausedStop[]): SameCauseGroup[] {
  const groups: SameCauseGroup[] = [];
  const byKey = new Map<string, SameCauseGroup>();
  stops.forEach((s, i) => {
    if (s.cause === null) {
      groups.push({ lead: i, others: [] });
      return;
    }
    const key = `${s.variant}\u0000${s.cause}`;
    const known = byKey.get(key);
    if (known) {
      known.others.push(i);
      return;
    }
    const group = { lead: i, others: [] };
    byKey.set(key, group);
    groups.push(group);
  });
  return groups;
}

/** Longest cause text kept, in characters. */
export const MAX_CAUSE_LENGTH = 500;

/**
 * Runs in the page: what removes focus from each element, as a key that stops with the same
 * cause share. The inline `onfocus` or `onfocusin` attribute (its text, spaces collapsed), else a
 * function set as the `onfocus` property (its source). Null when neither is there (a listener
 * added with `addEventListener` can't be read from the page) or the element is gone. Text is cut
 * to a bounded length before the spaces are collapsed. Self-contained: it is serialized into the
 * page, so it can't use module-level names.
 */
export function focusRemovedCauses(selectors: string[]): (string | null)[] {
  const h = window.__clearA11y;
  const max = 500; // MAX_CAUSE_LENGTH
  const clean = (text: string) =>
    text
      .slice(0, max * 4)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  return selectors.map((s) => {
    const el = h?.query(s) ?? null;
    if (!el) return null;
    for (const name of ['onfocus', 'onfocusin']) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      const text = clean(value);
      if (text) return `attr:${name}:${text}`;
    }
    // Not `instanceof HTMLElement`: an element from another realm is not one.
    const prop = (el as { onfocus?: unknown }).onfocus;
    if (typeof prop !== 'function') return null;
    try {
      const source = clean(Function.prototype.toString.call(prop));
      return source ? `prop:onfocus:${source}` : null;
    } catch {
      return null;
    }
  });
}

/**
 * The cause as a short phrase for a finding's message: the handler text (`onfocus="blur();"`),
 * with backticks replaced, cut to `max` characters. Null for an unknown cause. Pure; exported for tests.
 */
export function describeCause(cause: string | null, max = 60): string | null {
  if (cause === null) return null;
  const attr = /^attr:(onfocus|onfocusin):/.exec(cause);
  const text = attr
    ? `${attr[1]}="${cause.slice(attr[0].length)}"`
    : cause.startsWith('prop:onfocus:')
      ? `onfocus = ${cause.slice('prop:onfocus:'.length)}`
      : cause;
  // Backticks would end the code span the message puts the cause in.
  const plain = text.replace(/`/g, "'");
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}
