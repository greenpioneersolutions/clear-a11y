import type { SpeechTarget } from './speech.js';

/** Where the label a sighted user reads for a control comes from. */
export type LabelSource =
  | 'content' // the control's own text (buttons, links, tabs...)
  | 'label' // a <label> element
  | 'labelledby' // visible text referenced by aria-labelledby
  | 'adjacent' // the only text beside a field in its wrapper (a label that isn't a <label>)
  | 'nearby' // text where a field's label sits (before it or above it), not connected to it
  | 'placeholder' // placeholder text of an empty field
  | 'none';

/** A visible, actionable control as voice software sees it, with the label a sighted user reads. */
export interface VoiceControl extends SpeechTarget {
  /** Text a sighted user reads as the control's label (lines kept). */
  visibleLabel: string;
  labelSource: LabelSource;
  /**
   * For a `nearby` label: more than one text could be the field's label, or the nearest one is
   * not close enough to be sure (see `pickNearbyLabel`).
   */
  labelAmbiguous?: boolean;
  /**
   * For a `nearby` label: other text the field shows (its placeholder). When the name holds it,
   * the nearby text is taken to be something else, not the label.
   */
  otherLabels?: string[];
  /** The control's language (the nearest `lang`), for splitting words of scripts without spaces. */
  lang?: string;
  /**
   * For a button or link: the rendered size (CSS px) of the one image that is its content (an
   * `<img>`, or the `<input type="image">` itself). Its shape says whether it shows words.
   */
  picture?: { width: number; height: number };
  /**
   * For a button or link with no letters or digits in its text: the selector of the nearest
   * ancestor (up to three levels up) that holds other controls too, such as the row of a
   * carousel's dots. Controls with the same `set` are siblings (see `findNumberedSets`).
   */
  set?: string;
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
