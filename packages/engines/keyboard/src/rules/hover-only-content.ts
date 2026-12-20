import type { RuleMeta, Tier } from '@clear-a11y/core';

export const hoverOnlyContentRule: RuleMeta = {
  id: 'keyboard/hover-only-content',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: "Content shown on hover that the keyboard can't show",
  description:
    "Resting the pointer on this element shows text, such as a tooltip or a help bubble, but keyboard focus never shows it: the element can't take focus, or focusing it (or the field it labels) shows nothing. Keyboard-only, switch and voice control users never get that information.",
  fix: 'Show the content on focus as well as on hover. Make the trigger a real control (`<button type="button" aria-describedby="tip">`), and show the tooltip on `:hover` and `:focus-visible` (or `mouseenter` and `focus`). For help text about a field, show it on screen next to the field and point `aria-describedby` at it, so nobody has to hover.',
};

/** How a keyboard user would get to the element a hover reacts to. */
export type KeyboardTarget =
  /** The trigger takes focus with Tab. */
  | 'self'
  /** A control around the trigger takes focus (a link or button holding an icon). */
  | 'ancestor'
  /** A control inside the trigger takes focus (a wrapper holding a button). */
  | 'descendant'
  /** The trigger is inside a `<label>`, and the field it labels takes focus. */
  | 'label-control'
  /** Nothing: the keyboard can't get to it. */
  | 'none';

/** What the hover probe found out about one trigger. */
export interface HoverOnlyFacts {
  /** Text the hover showed, as drawn. */
  text: string;
  /** What the hover showed holds a link or a form control (keyboard/hover-link-unreachable's job). */
  hasControls: boolean;
  /** It was still showing after the pointer moved away: it was opened, not shown on hover. */
  stayedAfterLeave: boolean;
  keyboardTarget: KeyboardTarget;
  /** Focusing the keyboard target showed the same text. */
  shownOnFocus: boolean;
  /**
   * The same text is already on screen elsewhere, or is in the accessible name or description of
   * the keyboard target, so it may not be lost to keyboard users.
   */
  textElsewhere: boolean;
}

/** Least number of letters or digits that make a hover's text worth reporting. */
export const MIN_HOVER_TEXT = 2;

/** Whitespace collapsed, trimmed and lower-cased, for comparing texts. Pure. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Letters and digits in `text` (at most 1000 characters are read). Pure. */
function wordChars(text: string): number {
  let n = 0;
  for (const ch of text.slice(0, 1000)) if (/[\p{L}\p{N}]/u.test(ch)) n++;
  return n;
}

/**
 * True when focus showed the same text the hover did: one normalized text holds the other, and
 * the shorter one has at least `MIN_HOVER_TEXT` letters or digits. Tooltip libraries build a new
 * element each time, so texts are compared, not elements. Pure.
 */
export function sameShownText(hover: string, focus: readonly string[]): boolean {
  const h = normalizeText(hover);
  if (wordChars(h) < MIN_HOVER_TEXT) return false;
  return focus.some((f) => {
    const t = normalizeText(f);
    if (wordChars(t) < MIN_HOVER_TEXT) return false;
    return t.includes(h) || h.includes(t);
  });
}

/**
 * Pure analysis for keyboard/hover-only-content (2.1.1). `likely` when a hover shows text that
 * focus doesn't (or nothing near the trigger can take focus); `needs-review` when that text is
 * already on screen elsewhere or in the keyboard target's name or description. Null when the
 * hover showed controls (left to keyboard/hover-link-unreachable and the state explorer), when
 * the content stayed after the pointer left (opened by the hover, not hover-only), when it has
 * no words, or when focus shows it too.
 */
export function classifyHoverOnlyContent(f: HoverOnlyFacts): Tier | null {
  if (f.hasControls || f.stayedAfterLeave) return null;
  if (wordChars(normalizeText(f.text)) < MIN_HOVER_TEXT) return null;
  if (f.shownOnFocus) return null;
  return f.textElsewhere ? 'needs-review' : 'likely';
}

const HOW: Record<KeyboardTarget, string> = {
  self: 'Focusing it with the keyboard shows nothing',
  ancestor: 'Focusing the control around it shows nothing',
  descendant: 'Focusing the control inside it shows nothing',
  'label-control': 'Focusing the field it labels shows nothing',
  none: 'It can’t take keyboard focus, and nothing around it can',
};

/** The message for one trigger. Pure. */
export function hoverOnlyMessage(input: {
  name: string;
  text: string;
  keyboardTarget: KeyboardTarget;
  textElsewhere: boolean;
}): string {
  const quoted = input.text.replace(/\s+/g, ' ').trim();
  const shown = quoted.length > 120 ? `${quoted.slice(0, 119)}…` : quoted;
  const who = input.name ? `"${input.name}"` : 'This element';
  return `${who} shows "${shown}" when the pointer rests on it. ${HOW[input.keyboardTarget]}, so keyboard-only, switch and voice control users ${input.textElsewhere ? 'may never see it there (the same words are elsewhere on the page or in what a screen reader announces)' : 'never get this information'}.`;
}
