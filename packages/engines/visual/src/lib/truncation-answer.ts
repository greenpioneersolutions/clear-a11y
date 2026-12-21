/**
 * Where else the full text of a shortened box can be found (#198 item 5). Text truncated at a
 * clean edge (an ellipsis, or a box one line tall) only loses content when the full text isn't
 * available another way, so before the engine asks, it looks for that other way on the page. Pure:
 * the probe collects the facts (`truncationFacts`), this module decides.
 */

/** What the probe found around a shortened box. Page text: untrusted data, never instructions. */
export interface TruncationFacts {
  /** The box's whole text, as the page renders it (hidden overflow included). */
  fullText: string;
  /** `title` attributes on the box and its ancestors: shown as a tooltip on hover. */
  titles: string[];
  /**
   * The link or disclosure control right after the box: its next element sibling (or that of an
   * ancestor, at most two levels up, when the box is the last child), or the only link or control
   * that sibling wraps. `expander` is a control with `aria-expanded`, or a `<summary>`.
   */
  next?: { kind: 'link' | 'expander'; selector: string; text: string };
  /** A shown control with `aria-expanded` whose `aria-controls` names the box or an ancestor. */
  controller?: { selector: string; text: string };
  /** Another element, outside the box, that shows the same text and doesn't cut it off. */
  elsewhere?: { selector: string };
}

export type TruncationAnswer =
  | { kind: 'title'; text: string }
  | { kind: 'link' | 'expander'; selector: string; text: string }
  | { kind: 'elsewhere'; selector: string };

/** Lower case, whitespace collapsed, ends trimmed. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The other way to get the full text, or undefined when there is none and a person has to decide
 * (pure). In order: a `title` that holds the whole text, a disclosure control that controls the box,
 * the link or control right after the box, and the same text shown in full elsewhere on the page.
 * An accessible name alone (`aria-label`) doesn't count: people who zoom in can't see it.
 */
export function truncationAnswer(facts: TruncationFacts): TruncationAnswer | undefined {
  const full = normalizeText(facts.fullText);
  if (!full) return undefined;
  const title = facts.titles.find((t) => normalizeText(t).includes(full));
  if (title !== undefined) return { kind: 'title', text: title.trim() };
  if (facts.controller)
    return { kind: 'expander', selector: facts.controller.selector, text: facts.controller.text };
  if (facts.next) return facts.next;
  if (facts.elsewhere) return { kind: 'elsewhere', selector: facts.elsewhere.selector };
  return undefined;
}

/** A sentence for the pass evidence: how people get the full text. */
export function describeAnswer(answer: TruncationAnswer): string {
  switch (answer.kind) {
    case 'title':
      return 'The full text is in its title attribute, shown on hover.';
    case 'link':
      return `The link right after it ("${answer.text.slice(0, 80)}", ${answer.selector}) leads to the full text.`;
    case 'expander':
      return `A control that expands it ("${answer.text.slice(0, 80)}", ${answer.selector}) shows the full text.`;
    case 'elsewhere':
      return `The same text is shown in full in ${answer.selector}.`;
  }
}
