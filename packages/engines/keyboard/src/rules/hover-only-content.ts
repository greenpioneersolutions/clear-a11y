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

/** True when `text` has at least `MIN_HOVER_TEXT` letters or digits: worth reporting. Pure. */
export function hasHoverText(text: string): boolean {
  return wordChars(normalizeText(text)) >= MIN_HOVER_TEXT;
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

/** What the sampler decides for the next hover trigger. */
export type HoverSampleDecision =
  /** Hover it. */
  | 'probe'
  /** Skip it: triggers of the same shape hovered so far all gave no finding. */
  | 'same-shape'
  /** Skip it: `max` triggers were hovered already. */
  | 'budget';

/**
 * Picks which hover triggers get the real-pointer probe, in document order. Pages often repeat one
 * component many times (a help icon next to every feature): triggers of the same shape (tag,
 * classes, attribute names, role, parent, discovery source; `hoverShape`) behave the same, so
 * once the first `perShape` of a shape gave no finding, the rest of that shape is skipped, and the
 * probes go to triggers that look different. A shape that gave a finding keeps being probed.
 * Pure state machine, no I/O.
 */
export class HoverShapeSampler {
  private readonly shapes = new Map<string, { probed: number; reported: number }>();
  private probes = 0;
  private skipped = 0;

  constructor(
    private readonly max: number,
    private readonly perShape = 2,
  ) {}

  decide(shape: string): HoverSampleDecision {
    if (this.probes >= this.max) return 'budget';
    const s = this.shapes.get(shape) ?? { probed: 0, reported: 0 };
    if (s.probed >= this.perShape && s.reported === 0) {
      this.skipped++;
      return 'same-shape';
    }
    this.probes++;
    return 'probe';
  }

  /** Records what a probe of a trigger with this shape gave. */
  record(shape: string, reported: boolean): void {
    const s = this.shapes.get(shape) ?? { probed: 0, reported: 0 };
    s.probed++;
    if (reported) s.reported++;
    this.shapes.set(shape, s);
  }

  /** Probes made so far. */
  get count(): number {
    return this.probes;
  }

  /** Triggers skipped because their shape gave no finding. */
  get sameShape(): number {
    return this.skipped;
  }
}

/** The facts `hoverShape` combines: read from the trigger element in the page. */
export interface HoverShapeFacts {
  tag: string;
  classes: readonly string[];
  /** Attribute names, values left out (ids and `aria-describedby` targets differ per copy). */
  attributes: readonly string[];
  role: string;
  /** The parent's tag and classes, `span.tip-wrap`. */
  parent: string;
  /** Where discovery found it (`css`, `describedby`, `data-attr`). */
  source: string;
}

/** The shape key of a trigger: copies of one component share it. Pure. */
export function hoverShape(f: HoverShapeFacts): string {
  const attrs = f.attributes.filter((a) => a !== 'id' && a !== 'style');
  return [
    `${f.tag}.${[...f.classes].sort().join('.')}`,
    [...attrs].sort().join(','),
    f.role,
    f.parent,
    f.source,
  ].join('\u0000');
}
