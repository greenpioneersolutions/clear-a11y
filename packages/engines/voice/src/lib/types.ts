import type { SpeechTarget } from './speech.js';

/** Where the label a sighted user reads for a control comes from. */
export type LabelSource =
  | 'content' // the control's own text (buttons, links, tabs...)
  | 'label' // a <label> element
  | 'labelledby' // visible text referenced by aria-labelledby
  | 'adjacent' // the only text beside a field in its wrapper (a label that isn't a <label>)
  | 'placeholder' // placeholder text of an empty field
  | 'none';

/** A visible, actionable control as voice software sees it, with the label a sighted user reads. */
export interface VoiceControl extends SpeechTarget {
  /** Text a sighted user reads as the control's label (lines kept). */
  visibleLabel: string;
  labelSource: LabelSource;
  /** Resolved link destination, for links. */
  href?: string;
  tag: string;
}

/** An element that acts like a control for the mouse (or the keyboard) and what the tree says about it. */
export interface ClickableInfo {
  selector: string;
  /** Role in the accessibility tree ("generic", "StaticText", "none"...). */
  axRole: string;
  /** Hidden from the accessibility tree (aria-hidden, display: contents with no box...). */
  ignored: boolean;
  /** Accessible name, if any (title, alt...). */
  name: string;
  /** Rendered text of the element. */
  visibleText: string;
  /** A click-like listener is attached to the element itself. */
  ownListener: boolean;
  /** An onclick attribute or property. */
  onclick: boolean;
  /** In the Tab order through a tabindex attribute. */
  focusable: boolean;
  /** Shows a pointer cursor (the topmost element of a pointer region). */
  pointer: boolean;
  tag: string;
}
