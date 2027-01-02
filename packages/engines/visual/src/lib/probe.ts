import { ensureFrameHelpers, ensureHelpers, type Page } from '@clear-a11y/browser';
import type { ClipMeasure } from './clipping.js';
import { installComposedTree } from './composed.js';
import { installShadowWalk } from './shadow-walk.js';
import { installTargetPage } from './target-page.js';
import type { Box, TextBox } from './geometry.js';
import type { FontMeasure } from './text-size.js';
import type { TruncationFacts } from './truncation-answer.js';
import type { InlineSpacingMeasure } from '../rules/text-spacing-inline-important.js';
import type { ParagraphCandidate } from './spacing-coverage.js';
import type { GraphicPart } from './graphic-parts.js';
import type { ControlHit, HitOutcome } from '../rules/text-spacing-control-lost.js';
import type { LinkTextStyle } from '../rules/link-color-only.js';
import type { ContentItem } from '../rules/reflow-content-lost.js';
import type { FixedItem, FixedMeasure } from '../rules/reflow-fixed-cut-off.js';
import type { TallFixedMeasure } from '../rules/reflow-fixed-too-tall.js';
import type { PinnedBar } from '../rules/reflow-sticky-bars.js';
import type { CulpritStyle } from './reflow-cause.js';
import type { ZoomShortcutProbe } from '../rules/zoom-shortcut-blocked.js';

export interface ReflowCulprit {
  id: number;
  selector: string;
  box: Box;
  tag: string;
  /**
   * "exempt" = SC 1.4.10 two-dimensional exception (table, pre, code...); "media" = image-like;
   * "vertical" = text in a vertical writing mode inside a horizontal page (#197).
   */
  kind: 'content' | 'exempt' | 'media' | 'vertical';
  /** What sets its size, for the fix text (#197). */
  style: CulpritStyle;
}

export interface ReflowScroller {
  id: number;
  selector: string;
  box: Box;
  clientWidth: number;
  scrollWidth: number;
  /**
   * Is a data table, code, map, media or toolbar, or contains one that is itself wider than the
   * region (so it is what scrolls): covered by the SC exception. Also set for a region of
   * vertical text no taller than the screen, which is read by scrolling sideways only.
   */
  exempt: boolean;
  /** Buttons next to the region (up to 6), with their names: possible previous/next controls. */
  buttons: { id: number; name: string }[];
}

export interface ReflowMeasure {
  viewportWidth: number;
  scrollWidth: number;
  /**
   * Elements whose right edge passes the viewport (horizontal pages), or whose bottom edge passes
   * it (vertical pages, where content must fit the height instead).
   */
  culprits: ReflowCulprit[];
  scrollers: ReflowScroller[];
  /**
   * The page's principal writing mode (the body's, else the root's): text in vertical lines
   * (`writing-mode: vertical-rl | vertical-lr | sideways-*`) reflows to the 256 CSS px height and
   * scrolls sideways, so the bar for it is vertical scrolling (#197).
   */
  writingMode: 'horizontal' | 'vertical';
  viewportHeight: number;
  /** Largest scrollHeight of html and body. */
  scrollHeight: number;
}

export interface TargetInfo {
  id: number;
  selector: string;
  box: Box;
  /** Ids of targets that contain this one. */
  ancestors: number[];
  exempt?: 'inline' | 'user-agent';
  /** Matches a configured "equivalent control elsewhere" selector. */
  equivalent: boolean;
  /**
   * False for a plain link, button or summary (text only) whose box is exactly what the browser
   * draws for its text with no author styles, measured on a style-free copy in a shadow root.
   */
  authorSized: boolean;
  /** Absolute address of a link, unless it is a bare fragment or a `javascript:`, `data:` or `vbscript:` URL. */
  href?: string;
  /** Explicit or implied role, and a simple accessible name (for finding equivalent controls). */
  role?: string;
  name?: string;
  /**
   * Set when the target is the `<label>` of a visually hidden checkbox or radio (a custom
   * control drawn by its label): the hidden input's selector.
   */
  control?: string;
  /**
   * Found only by a click listener of its own (`markClickListeners`): not a link, button, form
   * control or element with a control role. A listener doesn't prove the spot is clickable.
   */
  listenerOnly?: true;
  /** Inside an open shadow root (a web component). */
  inShadow?: true;
  /**
   * In a same-origin frame (#562): `box` is placed in the top page, and `selector` is the
   * frame's selector and the target's, joined with ` >>> `.
   */
  inFrame?: true;
  /**
   * A child with no listener of its own that its parent's click listener acts on (#562): `action`
   * (an action attribute such as `data-action`) or `cursor` (only a pointer cursor the parent
   * lacks).
   */
  delegated?: 'action' | 'cursor';
  /** For `delegated`: the selector of the parent with the click listener. */
  delegatedFrom?: string;
  html: string;
}

/** What the SC 2.5.8 size fix of a target depends on (#207 lead 4), read from its computed style. */
export interface TargetFixFacts {
  display: string;
  boxSizing: 'content-box' | 'border-box';
  /** Left and right padding plus border widths, CSS px. */
  padX: number;
  /** Top and bottom padding plus border widths, CSS px. */
  padY: number;
  /** A replaced element (`img`, `input`, `select`...): a minimum size applies even inline. */
  replaced: boolean;
  /**
   * The spacing fix can be tried by moving it with the CSS `translate` property: it is an HTML
   * element that can be transformed (not a non-replaced inline box) and has no `translate` yet.
   */
  movable: boolean;
}

export interface ContrastCandidate {
  id: number;
  selector: string;
  clip: Box;
  color: string;
  opacity: number;
  fontSize: number;
  fontWeight: number;
  /**
   * Why axe-core can't settle the contrast: `background-image` (image or gradient behind the
   * text), `overlap` (other painted content between the text and its background, or the text's
   * box drawn over other content, like a tooltip), `obscured` (another element covers part of the
   * text).
   */
  reason: 'background-image' | 'overlap' | 'obscured' | 'solid';
  text: string;
  /**
   * Set when the element's own text is only symbols (an arrow, a check mark): axe-core leaves
   * those open ("only non-text characters") on any background, so they are measured even on a
   * solid one (`reason: 'solid'`), against SC 1.4.11's 3:1. `alone`: the symbol is the only
   * visible content of its link, button, cell, list item or parent. `iconLetter`: the content is
   * one letter used as an icon (a close button's "X" named "Close", `isIconLetter`), which axe
   * leaves open as "too short to determine if it is actual text content".
   */
  symbols?: { alone: boolean; iconLetter?: boolean };
  /**
   * What is measured when it isn't the element's own text (#188): its `placeholder` (shown while
   * the field is empty), the text of its `::before` or `::after`, or its own text painted as
   * `gradient` text (a background image clipped to the glyphs, with a transparent fill). Each
   * kind is captured with only that part hidden in the second shot.
   */
  part?: 'placeholder' | 'before' | 'after' | 'gradient';
  /** Gradient text: the background image the glyphs are filled with (`color` is then empty). */
  fill?: string;
  /**
   * The color pair, for the measuring order: the text color and the element that paints the
   * background behind it (`planContrast` measures one of each pair first).
   */
  pair?: string;
  /**
   * Set when the background is one solid color fully determined by CSS (no image, overlap,
   * filter or blending on the way): candidates with the same key have the same contrast, so one
   * measurement stands for all of them.
   */
  sameAs?: string;
  /**
   * Generated text (#188) drawn on a box that paints its own opaque background color with no
   * image: the element's, for a `::before`/`::after` in its flow, or the pseudo-element's own,
   * when it is positioned. A numbered badge over a screenshot is the usual case. Only glyph
   * pixels on that color are measured, so the box's anti-aliased edge and the image around it
   * (pixels the two shots can render a level apart) don't count as glyphs.
   */
  ownFill?: string;
}

/**
 * A link, button or other control with words in it, for SC 1.4.3 in its hover and focus states
 * (#188 item 3). Top document only: the pointer and focus are moved for real.
 */
export interface StateTextCandidate {
  /** The control: what is hovered and focused. */
  id: number;
  selector: string;
  /** The control's text, shortened. */
  name: string;
  kind: 'link' | 'button' | 'control';
  /** The elements holding the control's visible words (the control or ones inside it), at most 3. */
  texts: number[];
  /**
   * The resting look: the control's tag, classes and role, and each text's colors and the
   * backgrounds behind it. Controls with the same key are styled alike; one of each is measured
   * first (`planStateGroups`).
   */
  styleKey: string;
  /**
   * The control, one of its text elements or an ancestor has a hover or focus listener of its own
   * (`markHoverListeners`): script may change its look, which forcing `:hover` and `:focus` in
   * CSS can't show, so it is always measured for real.
   */
  listened: boolean;
}

/** A control's text as it looks now, for comparing rest with hover and focus. */
export interface StateTextStyle {
  /** The pointer is over the control (`:hover`). */
  hovered: boolean;
  /** Focus is on the control and it matches `:focus-visible`: what a keyboard user sees. */
  focusVisible: boolean;
  /** One entry per text element, in the order of `StateTextCandidate.texts`. */
  texts: {
    /**
     * Everything that decides the text's contrast: its color, opacity, shadow, size and weight,
     * and each background, filter and blend mode behind it up to the first opaque one. A state
     * that leaves it unchanged shows the text as at rest.
     */
    look: string;
    color: string;
    opacity: number;
    fontSize: number;
    fontWeight: number;
    /**
     * Read only when asked (`stateTextStyle(id, texts, true)`): the background behind the text
     * when CSS alone decides it, as in `ContrastCandidate.sameAs` (translucent colors up to the
     * first opaque one, no image, filter, blend mode or mask on the way), the text has no shadow,
     * and nothing else is drawn over or under it at five points of its box, all on screen. Real
     * pixels then give every glyph pixel the same ratio, so texts with the same color, threshold
     * and `solid` measure the same (`stateMeasureKey`).
     */
    solid?: string;
  }[];
}

/** What `setHidden` hides: the element's own text by default, or one part of it (#188). */
export type HidePart = NonNullable<ContrastCandidate['part']> | 'unclip' | 'mask';

/** The text-contrast candidates of a page view, and what the probe could not hand over. */
export interface ContrastCandidates {
  candidates: ContrastCandidate[];
  /** More candidates were left after `limit` of one kind (ADR 0026 `cap`). */
  truncated: boolean;
  /**
   * Visible text the measurement can't handle: a transparent text fill without a background
   * clipped to the text (outlined text), or a fill drawn over a background clipped to the text.
   * Counted so the page view is marked incomplete.
   */
  unmeasured: number;
}

export interface NonTextCandidate {
  id: number;
  selector: string;
  box: Box;
  borders: { top: number; right: number; bottom: number; left: number };
  /** Computed border colors, per side: a side that is off screen is judged by a matching one. */
  borderColors: { top: string; right: string; bottom: string; left: string };
  /** Has a box shadow, which can draw a cue on one side only. */
  shadow: boolean;
  /**
   * For fields and icon-only buttons: the computed `box-shadow` at rest (left out while focus is
   * in the control, whose ring may be its focus style). A ring in it (`0 0 0 2px #555`) is
   * measured as the control's border (`outerRingWidth`, #194).
   */
  boxShadow?: string;
  /**
   * `toggle`: the drawn box of a checkbox, radio button or switch; `slider`: a slider's track and
   * thumb (#194). Both are measured only when the author drew them, never a browser-drawn input.
   */
  kind: 'input' | 'icon-button' | 'toggle' | 'slider';
  /** For `toggle` and `slider`: the control it is. */
  control?: 'checkbox' | 'radio' | 'switch' | 'slider';
  /**
   * Largest corner radii in px (horizontal, vertical), scaled as CSS does when they don't fit: a
   * round radio or a pill switch has no straight edge where the box's middle would be sampled.
   */
  radius?: { x: number; y: number };
  /** Computed background color of the drawn box (`toggle`), to confirm the right box was found. */
  background?: string;
  /** The drawn box is not the control: a styled sibling or a `::before`/`::after` box. */
  drawn?: 'sibling' | 'pseudo';
  /** Native checkbox, radio or range whose state can be changed without events. */
  native?: boolean;
  /**
   * For `toggle`: paints outside its border box at rest (an outer box shadow or an outline), which
   * the boundary samples can't see, so its boundary is not judged.
   */
  outside?: boolean;
  /** Checked now (native `checked`, or `aria-checked="true"`). */
  checked?: boolean;
  /** The probe id of the control people focus, when the drawn box is another element. */
  controlId?: number;
  /** For a `::before`/`::after` box: its border box relative to its element's border box. */
  pseudo?: Box;
  /**
   * For a borderless field with a visible `<label>` just above it: the label's box relative to the
   * field's border box (the label area pass, #194 item 3).
   */
  label?: Box;
}

/**
 * An informative graphic for SC 1.4.11 (#194 item 4): a named inline `<svg>`, a small SVG icon
 * shown with `<img>`, an element with `role="img"` (a `<canvas>` chart too), an `<img>` or
 * `<canvas>` named as a chart, or the SVG icon of an icon-only link (#562).
 */
export interface GraphicCandidate {
  id: number;
  selector: string;
  /** Its accessible name (cut to 120 characters), quoted in the finding; a link icon's is the link's. */
  name: string;
  kind: 'svg' | 'img' | 'role-img' | 'canvas' | 'link-icon';
  /**
   * How its parts are measured one by one when the whole graphic reaches 3:1 (#562): `svg` for an
   * inline SVG larger than an icon (a side over 64 CSS px), shape by shape; `raster` for an `<img>`
   * or `<canvas>` named as a chart, colour by colour. Icons are measured whole only.
   */
  parts?: 'svg' | 'raster';
  /**
   * SVG `<text>` and `<foreignObject>` inside the graphic. They are hidden in both shots, so only
   * the drawn parts are measured: text is measured as text (SC 1.4.3).
   */
  textIds: number[];
}

/** A link inside a block of text, with its style and the style of the text around it (SC 1.4.1). */
export interface LinkCandidate {
  id: number;
  selector: string;
  /** The link's text, shortened. */
  name: string;
  /**
   * Shares a line with text that is not a link and is longer than the link's own text: it sits
   * inside a sentence.
   */
  inSentence: boolean;
  link: LinkTextStyle;
  /** The block's own text style. */
  block: LinkTextStyle;
  /** The style most of the text around the link has (by characters). */
  text: LinkTextStyle;
  /** That text is the block's own (or another box), not an inline element inside it. */
  textIsBlock: boolean;
  /** Holds an image or an icon drawn with ::before or ::after. */
  icon: boolean;
}

/**
 * Where a hover or focus trigger was found. The first four come from the shared discovery in
 * `@clear-a11y/browser` (`findHoverTriggers`); the others are engine-visual's own (#211 item 1).
 */
export type HoverTriggerSource =
  | 'css'
  | 'nested-list'
  | 'describedby'
  | 'data-attr'
  /** A hidden `role="tooltip"` that no `aria-describedby` points at: its labelled or nearby element. */
  | 'role-tooltip'
  /** `interestfor`, or `popovertarget` pointing at a `popover="hint"`. */
  | 'popover'
  /** A `mouseenter`, `mouseover`, `pointerenter`, `pointerover`, `focusin` or `focus` listener. */
  | 'listener'
  /** An `aria-haspopup` item in navigation, a menu bar or the page header. */
  | 'haspopup';

export interface HoverTrigger {
  id: number;
  selector: string;
  source: HoverTriggerSource;
  /**
   * The component it belongs to: where it was found, its tag, its classes and the kind of content
   * it points at. Triggers with the same signature are copies of one component (`triggerGroups`).
   */
  signature: string;
}

/** A trigger found by the shared discovery, to resolve in the page. */
export interface SharedHoverTrigger {
  selector: string;
  source: HoverTriggerSource;
}

export interface NewContent {
  id: number;
  selector: string;
  box: Box;
  /** Out of flow (absolute/fixed) and drawn over other text or controls. */
  obscures: boolean;
  /** Communicates an input error (role=alert): exempt from the dismissible requirement. */
  isError: boolean;
  /**
   * Inside a live region (`role="status"`, `"alert"` or `"log"`, or `aria-live`): a message that
   * may hide itself because it is no longer valid, which 1.4.13 allows.
   */
  live: boolean;
}

/** In-page API installed as `window.__ca11yVisual`. */
export interface VisualProbe {
  /**
   * Elements that clip their content (`overflow: hidden | clip`) and hold visible text, with how
   * much they hide. Walks open shadow roots and same-origin frames (`__ca11yComposed`).
   *
   * With `generatedOnly` (#212 item 5), instead the clipping boxes that hold no text nodes but show
   * words drawn by CSS `::before`/`::after` (on the box or inside it): the text the default call
   * can't see. These are found in open shadow roots and same-origin frames too.
   */
  clipping(generatedOnly?: boolean): ClipMeasure[];
  /**
   * The clipping boxes with these probe ids, measured with the generated text (`::before` and
   * `::after` content) of each box and everything inside it turned off, then turned on again. The
   * rule that turns it off goes in each box's own document or open shadow root.
   */
  clipsWithoutGenerated(ids: number[]): ClipMeasure[];
  /**
   * Ids of every element that has visible text of its own, plus all their composed ancestors:
   * the elements on screen with text in them. Taken at a baseline so `newlyClipped` can tell an
   * element that only starts clipping after a change from one the change created.
   */
  renderedTextIds(): number[];
  /**
   * Computed font sizes of up to `max` rendered elements with visible text of their own, and of
   * text-based form controls (text inputs, selects, text areas, buttons), in composed tree order.
   */
  fontSizes(max: number): FontMeasure[];
  /**
   * Line boxes of text elements and controls, in page coordinates, for the overlap checks. Walks
   * open shadow roots and same-origin frames (`__ca11yComposed`); text in a frame is placed in the
   * top page and cut to where the frame shows it.
   */
  textBoxes(maxText: number, maxControls: number): TextBox[];
  /**
   * Boxes of the words drawn by CSS `::before`/`::after` on up to `max` elements that have no text
   * in the HTML, on themselves or inside them (a label or badge made of generated content), as
   * `generated` text boxes in page coordinates, for the text-spacing overlap check (#212 item 5).
   * Controls are left out (`textBoxes` measures them as controls), and so is fixed content. Walks
   * open shadow roots and same-origin frames.
   */
  generatedTextBoxes(max: number): TextBox[];
  /**
   * Up to `max` spacing properties (letter-spacing, word-spacing, line-height) that a style
   * attribute declares with `!important` on an element with visible text of its own, with the used
   * value, the font size and how many lines the element's own text takes (SC 1.4.12; W3C ACT
   * 24afc2, 9e45ec, 78fd32). Walks open shadow roots and same-origin frames.
   */
  inlineSpacing(max: number): InlineSpacingMeasure[];
  /** The element with this probe id (for CDP lookups), or undefined when it is gone. */
  element(id: number): Element | undefined;
  reflow(): ReflowMeasure;
  /** Links, buttons and form controls shown now (SC 1.4.10, F102), top document and shadow roots. */
  contentItems(max: number): ContentItem[];
  /** Clicks the element (`HTMLElement.click()`); false when it is gone. */
  click(id: number): boolean;
  /** Whether a toggle shows its content now: `aria-expanded`, an open popover or `<details>`. */
  toggleOpen(id: number): boolean | undefined;
  /** Horizontal scroll position of an element. */
  scrollLeftOf(id: number): number | undefined;
  setScrollLeft(id: number, left: number): void;
  /** Fixed-position elements with their text and controls, in viewport coordinates. */
  fixedElements(max: number): FixedMeasure[];
  /**
   * Fixed-position elements with the text and controls they paint outside any box that scrolls
   * vertically, and those boxes, in viewport coordinates: what can't be reached when the element
   * is taller than the screen (#197).
   */
  tallFixedElements(max: number): TallFixedMeasure[];
  /** Outermost fixed and sticky elements in the viewport, in viewport coordinates. */
  pinnedBars(): PinnedBar[];
  /**
   * SC 2.5.8 targets (#207): links, buttons and controls in the top document and in open shadow
   * roots (`__ca11yShadowWalk`), the labels that draw hidden checkboxes and radios, and the
   * small elements `markClickListeners` marked that are none of those (`listenerOnly`). Also
   * (#562) the links, buttons and controls of same-origin frames (`inFrame`, placed in the top
   * page; only those the frame shows in full), and the small children a parent's own click
   * listener acts on (`delegated`).
   */
  targets(equivalentSelectors: string[]): TargetInfo[];
  /**
   * How many drawn frames (at least 24 by 24 CSS px) can't be read (#562): cross-origin, sandboxed
   * without `allow-same-origin`, or not loaded. Their targets are not measured.
   */
  unreadFrames(): number;
  /**
   * Scrolls the target into view and tests points `step` px apart, up to `reach` px around its
   * box, with `document.elementFromPoint`. Each sample is `[dx, dy, hit]`, relative to the
   * element's top-left corner; `hit` is 1 when the point lands on the target, a descendant, or
   * (checkbox, radio) a label of it or the control a label is for. Undefined when it is gone.
   */
  hitSamples(id: number, reach: number, step: number): [number, number, number][] | undefined;
  /**
   * Hit-tests links, buttons and fields at up to 12 points each (20%, 50% and 80% across and down
   * each of their first three line boxes), scrolling the window, and only the window, to each one
   * that isn't fully in view: a box that hides its overflow is never scrolled, so a control pushed
   * out of one stays out (SC 1.4.12 lost function, #212). `ids` measures those controls again;
   * `null` lists up to `max` controls of the top document. The scroll position is put back.
   */
  controlHits(ids: number[] | null, max: number): ControlHit[];
  /** The ids among `ids` whose element hides some of its content now (scroll size over client size). */
  overflowingNow(ids: number[]): number[];
  /**
   * Draws (box) or removes (undefined) a 24px circle centered on a page box, for the screenshot
   * of a target-size finding. It takes no clicks and is removed right after the screenshot.
   */
  targetCircle(box: Box | undefined, diameter: number): void;
  /** What the size fix of a target depends on (#207 lead 4); undefined when it is gone. */
  targetFixFacts(id: number): TargetFixFacts | undefined;
  /**
   * Tries a fix on target `id` (#207 lead 4): sets `declarations` on its style attribute as
   * `!important`, with transitions off, and returns the page boxes of `ids` (null for a gone
   * element) in that layout. The style attribute is then put back exactly as it was, in the same
   * task, so the page never paints the change. Undefined when the target is gone or not HTML.
   */
  targetFixTrial(
    id: number,
    declarations: [string, string][],
    ids: number[],
  ): (Box | null)[] | undefined;
  /**
   * In page order, up to `limit` of each kind: text elements whose background is not one solid
   * color; placeholders, `::before`/`::after` text and gradient text on any background; elements
   * whose own text is only symbols. Walks open shadow roots and same-origin frames. `planContrast`
   * picks the measuring order.
   */
  contrastCandidates(limit: number): ContrastCandidates;
  /**
   * Links, buttons and other controls of the top document with words in them, drawn and not
   * disabled, in page order, at most `max` (#188 item 3). `truncated`: more were left.
   */
  stateTextCandidates(max: number): { candidates: StateTextCandidate[]; truncated: boolean };
  /**
   * How the control's text elements look now, and whether it is hovered or focused. `solid`: also
   * read each text's `solid` background (on screen only; nothing is scrolled).
   */
  stateTextStyle(id: number, texts: number[], solid?: boolean): StateTextStyle | undefined;
  /**
   * The elements the forced-state pre-pass (#188) sets `:hover` and `:focus` on, as three arrays
   * the DevTools protocol resolves: the control; the elements above it (all of them match
   * `:hover` while it is hovered, and `:focus-within` while it has focus); and the elements inside
   * it that hold its words, with those between (the pointer may rest on one of them). Undefined
   * when the control is gone.
   */
  stateChain(id: number, texts: number[]): [Element[], Element[], Element[]] | undefined;
  /**
   * The box around the element's own text in viewport coordinates, without scrolling (a scroll
   * would move a hovered control out from under the pointer). Undefined when it has none.
   */
  ownTextBoxNow(id: number): Box | undefined;
  /**
   * Makes CSS transitions end at once (true) or puts them back (false), so a hover or focus style
   * is read and captured at its end value, not part of the way there.
   */
  setTransitionsOff(off: boolean): void;
  nonTextCandidates(max: number): NonTextCandidate[];
  /**
   * Informative graphics, at most `max` (#194 item 4): named inline SVG, SVG icons shown with
   * `<img>` at most 64 CSS px on a side, and `role="img"` elements without text of their own or
   * raster content. Left out: decorative graphics (`aria-hidden`, empty `alt`,
   * `role="presentation"`/`"none"`), logos, graphics inside a control or label (measured with the
   * control), graphics inside another graphic, and frames. Open shadow roots are walked.
   */
  graphicCandidates(max: number): GraphicCandidate[];
  /**
   * The drawn shapes of the inline SVG graphic `id` (#562): `path`, `line`, `polyline`, `polygon`,
   * `circle`, `ellipse` and `rect` with a visible fill or stroke, outside `defs`, `clipPath`,
   * `mask`, `marker`, `pattern`, `symbol`, `text` and `foreignObject`. Null when it isn't an SVG or
   * has more than `max` shapes (a map or an illustration).
   */
  graphicParts(id: number, max: number): GraphicPart[] | null;
  /**
   * Hover and focus triggers, at most `max`: the shared ones (`findHoverTriggers`, resolved from
   * their selectors) and engine-visual's own sources, in priority order, each element once. Only
   * elements that are drawn and not inert or behind an open modal count. Open shadow roots are
   * searched too (`aria-describedby` and `role="tooltip"` resolved in their own root), and
   * selectors use `deepSelector` (`host >>> path`); elements in closed shadow roots are left out.
   */
  hoverCandidates(shared: SharedHoverTrigger[], max: number): HoverTrigger[];
  /**
   * How many marked hover or focus listener targets (`markHoverListeners`) are in a closed shadow
   * root: likely triggers whose content can't be read, so they are left untested.
   */
  hoverClosedCount(): number;
  /**
   * Scrolls the element into view and returns, in viewport coordinates, its bounding box, its
   * first line box with a size (`getClientRects`: a link that wraps across lines has one box per
   * line, and the middle of its bounding box can fall between them) and the viewport's size.
   * Undefined when it is gone. `hoverPointOf` (hover.ts) turns these into points to try.
   */
  hoverRects(
    id: number,
  ): { box: Box; firstLine?: Box; viewport: { width: number; height: number } } | undefined;
  /**
   * The first of `points` (viewport coordinates) where the element itself, not something on top
   * of it, is hit. Undefined when there is none.
   */
  firstHit(id: number, points: { x: number; y: number }[]): { x: number; y: number } | undefined;
  /** The pointer is over the element (it matches `:hover`). */
  isHovered(id: number): boolean;
  /** The element's box in viewport coordinates now, without scrolling. */
  boxNow(id: number): Box | undefined;
  /**
   * Where a keyboard user would put focus to get what the trigger shows: the trigger when it can
   * take focus with Tab, else the focusable element around it, the field its `<label>` labels, or
   * the first focusable element inside it. Undefined when there is none.
   */
  keyboardTarget(id: number): number | undefined;
  /** Focus is on the element or inside it. */
  hasFocus(id: number): boolean;
  /**
   * How many of the viewport points are not on the trigger or on any of the content elements (the
   * element hit there is neither inside one of them nor one of them).
   */
  pathMisses(points: { x: number; y: number }[], triggerId: number, contentIds: number[]): number;
  /**
   * Hides the elements with `visibility: hidden` (true) or puts their style attributes back
   * exactly as they were (false), for a capture of what they cover.
   */
  setLifted(ids: number[], lifted: boolean): void;
  /** For each trigger, whether it contains another of the list (a wrapper around a trigger). */
  wrapsOther(ids: number[]): boolean[];
  /** Whether the element contains, or is inside, one of `others`. */
  nestedWith(id: number, others: number[]): boolean;
  /** Links inside text, up to `max`, with their resting style and that of the text around them. */
  linkCandidates(max: number): LinkCandidate[];
  /**
   * A link's style as it is now, measured like `linkCandidates` does, and whether it is under the
   * pointer or has focus.
   */
  linkStyle(id: number): { style: LinkTextStyle; hovered: boolean; focused: boolean } | undefined;
  /**
   * Scrolls the link into view and returns the center of its first line box, in viewport
   * coordinates. Undefined when it is gone or something else is on top of it there.
   */
  linkPoint(id: number): { x: number; y: number } | undefined;
  /** Scrolls the element into view and returns its viewport box. */
  viewportBox(id: number): Box | undefined;
  /**
   * Scrolls the element into view and returns the box around its own text, in viewport
   * coordinates (the top viewport, for text in a frame). Undefined when it is gone or has no
   * rendered text.
   */
  textViewportBox(id: number, part?: ContrastCandidate['part']): Box | undefined;
  /**
   * For an element in a same-origin frame: the part of the top viewport where that frame shows
   * its content. Undefined for an element of the top document.
   */
  frameBounds(id: number): Box | undefined;
  /** The viewport's size without scrollbars, in CSS pixels. */
  viewportSize(): { width: number; height: number };
  /**
   * Scrolls the control into view and returns its viewport box and the part of the viewport where
   * its surroundings can be seen: the viewport, cut by every ancestor that clips its overflow (a
   * dialog or list that scrolls), up to the top layer or a fixed ancestor. Undefined when gone.
   */
  controlView(id: number): { box: Box; bounds: Box } | undefined;
  focus(id: number): void;
  blur(): void;
  /** Blurs the element when it has focus (or holds the focused element). True when it did. */
  blurIfFocused(id: number): boolean;
  /**
   * Changes a native checkbox or radio button's `checked`, or a range input's value (to its other
   * end), without firing events, so only CSS redraws it. False when nothing changed.
   * `restoreState` puts back every control it changed (a whole radio group too).
   */
  flipState(id: number): boolean;
  restoreState(): void;
  /**
   * Remembers the scroll position of the window and of every element that can scroll, so
   * `restoreScroll` can put them back after checks that scroll controls and text into view.
   */
  saveScroll(): void;
  /** Puts back what `saveScroll` remembered, at once (whatever `scroll-behavior` says). */
  restoreScroll(): void;
  /**
   * Hides the element's text for the second contrast shot (`part` picks the placeholder, the
   * `::before`/`::after` text, or the background of gradient text), or shows it again. For
   * gradient text, `mask` draws the glyphs in magenta without the background (where they are) and
   * `unclip` paints the background over the element's whole box (the color of each glyph pixel).
   */
  setHidden(id: number, hidden: boolean, part?: HidePart): void;
  scaleFonts(factor: number): void;
  restoreFonts(): void;
  /**
   * For a box that shortens its text (#198): its whole text, the `title` attributes on it and its
   * ancestors, the link or disclosure control right after it, a disclosure control that names it
   * in `aria-controls`, and another element (among the first `max`) that shows the same text
   * without cutting it off. Undefined when the box is gone.
   */
  truncationFacts(id: number, max: number): TruncationFacts | undefined;
  /**
   * Sends the browser's zoom-in shortcuts to the page as synthetic events on `<body>` (Ctrl and
   * Cmd with "=" and "+", and a Ctrl + wheel-up), and reports which ones a script cancelled with
   * `preventDefault()`. Only listeners on the window, the document or `<body>` see them. Wheel
   * listeners there are passive unless the page asked otherwise, and then can't cancel, as in a
   * real zoom gesture.
   */
  zoomShortcuts(): ZoomShortcutProbe;
  /**
   * Applies (true) or removes (false) the WCAG 1.4.12 text spacing: the W3C bookmarklet's style in
   * the document, in every open shadow root and in every same-origin frame, and on elements whose
   * style attribute sets one of the properties with `!important` (which beats any style sheet), the
   * same values as `!important` inline styles. Removing it puts back each changed style attribute
   * exactly as it was.
   */
  setTextSpacing(on: boolean): void;
  /**
   * Up to `max` `<div>` and `<li>` elements with text of their own, with what decides whether they
   * work as paragraphs (#212 item 5; `paragraphBlocks`). Walks open shadow roots and same-origin
   * frames.
   */
  paragraphCandidates(max: number): ParagraphCandidate[];
  /**
   * Gives the elements with these probe ids the WCAG paragraph spacing (`margin-bottom: 2em`) as an
   * inline `!important` style; `null` puts back each changed style attribute exactly as it was.
   */
  setParagraphSpacing(ids: number[] | null): void;
  snapshotVisible(): void;
  newlyVisible(): NewContent[];
  visibleIds(ids: number[]): boolean[];
  /**
   * What hover content shows, for the zoomed 1.4.13 check (#211 lead 2): the union of the
   * rendered text line boxes and of the images, SVG, canvases and form controls inside these
   * elements (open shadow roots included), in viewport coordinates. Visually hidden text (clipped
   * to a pixel) doesn't count. Elements in frames are left out. Undefined when nothing shows.
   */
  hoverInk(ids: number[]): Box | undefined;
  /**
   * The viewport without scrollbars, the document's scroll size, and whether the root element is
   * in a vertical writing mode, for the zoomed 1.4.13 check.
   */
  pageExtent(): {
    width: number;
    height: number;
    scrollWidth: number;
    scrollHeight: number;
    vertical: boolean;
  };
}

declare global {
  interface Window {
    /** Installed by `ensureProbe(page)` before any engine code calls it. */
    __ca11yVisual: VisualProbe;
  }
}

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Requires `window.__clearA11y` (ensureHelpers) for selectors and visibility, and
 * `window.__ca11yComposed` (installComposedTree) to reach shadow roots and frames.
 * `window.__ca11yShadowWalk` (installShadowWalk) walks the top document's open shadow roots only.
 */
export function installVisualProbe(): void {
  if (Object.prototype.hasOwnProperty.call(window, '__ca11yVisual')) return;
  // ensureProbe() installs the shared helpers and the composed tree first.
  const H = window.__clearA11y as NonNullable<Window['__clearA11y']>;
  const C = window.__ca11yComposed;
  const S = window.__ca11yShadowWalk;
  const ids = new WeakMap<Element, number>();
  const byId = new Map<number, Element>();
  let next = 1;
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (id === undefined) {
      id = next++;
      ids.set(el, id);
      byId.set(id, el);
    }
    return id;
  };
  const pageBox = (r: DOMRect | DOMRectReadOnly): Box => ({
    x: r.x + window.scrollX,
    y: r.y + window.scrollY,
    width: r.width,
    height: r.height,
  });
  const all = (): Element[] => Array.from(document.body.querySelectorAll('*'));
  const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'TITLE']);
  const INTERACTIVE =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [onclick], ' +
    '[role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], ' +
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="switch"], [role="option"]';

  /** Hidden for sighted users even though it may have a box: opacity 0 or visually-hidden clipping. */
  const renderCache = new Map<Element, boolean>();
  /**
   * The open modal, if any. Content outside it is inert and sits behind the backdrop, so it is
   * not what a sighted user is looking at in this state and must not be measured.
   */
  const openModal = (): Element | null => {
    const native = document.querySelector('dialog:modal');
    if (native) return native;
    return (
      Array.from(document.querySelectorAll('[aria-modal="true"]')).find((m) => {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      }) ?? null
    );
  };
  // Composed (C.*) so content in shadow roots and frames is judged by its hosts and frames too.
  const isRendered = (el: Element | null): boolean => {
    if (el && C.closest(el, '[inert]')) return false;
    const modal = el ? openModal() : null;
    if (el && modal && !C.contains(modal, el) && !C.contains(el, modal)) return false;
    return isRenderedInPage(el);
  };
  /**
   * True when `parent` doesn't render `child`: a closed `<details>` renders only its summary
   * (Chrome lays the rest out under `content-visibility: hidden`, so boxes can look real), and
   * `content-visibility: hidden` (also `hidden="until-found"`) skips an element's contents.
   */
  const contentsSkipped = (parent: Element | null, child: Element): boolean => {
    if (!parent) return false;
    // Not `instanceof`: an element in a frame belongs to the frame's realm.
    if (parent.localName === 'details' && !(parent as HTMLDetailsElement).open)
      return parent.querySelector(':scope > summary') !== child;
    return C.style(parent).contentVisibility === 'hidden';
  };
  const isRenderedInPage = (el: Element | null): boolean => {
    if (!el || el === document.documentElement) return true;
    const cached = renderCache.get(el);
    if (cached !== undefined) return cached;
    const cs = C.style(el);
    let ok = true;
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) ok = false;
    else if (
      cs.overflow !== 'visible' &&
      (el as HTMLElement).clientWidth <= 2 &&
      (el as HTMLElement).clientHeight <= 2
    )
      ok = false;
    else if (cs.clip && cs.clip !== 'auto' && /rect\(\s*0/.test(cs.clip)) ok = false;
    else if (/inset\(\s*50%/.test(cs.clipPath)) ok = false;
    else if (contentsSkipped(C.parent(el), el)) ok = false;
    else ok = isRenderedInPage(C.parent(el));
    renderCache.set(el, ok);
    return ok;
  };

  const ownText = (el: Element): Text[] =>
    Array.from(el.childNodes).filter(
      (n): n is Text => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
    );

  /**
   * True when one of the element's own text line boxes overlaps the viewport box by at least
   * `min` px each way. A box that spans two lines of a paragraph covers its text even where a
   * single point would fall in the gap between the lines; the element's padding still hides
   * nothing.
   */
  const ownTextUnder = (el: Element, box: DOMRect, min = 4): boolean =>
    ownText(el).some((t) => {
      const range = document.createRange();
      range.selectNodeContents(t);
      return Array.from(range.getClientRects()).some(
        (r) =>
          Math.min(r.right, box.right) - Math.max(r.left, box.left) >= min &&
          Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) >= min,
      );
    });

  const hasVisibleText = (el: Element): boolean => {
    // The element's own document: it may be in a frame.
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || SKIP_TEXT.has(parent.tagName)) continue;
      if ((n.textContent ?? '').trim() && H.isVisible(parent)) return true;
    }
    return false;
  };

  const clips = (v: string) => v === 'hidden' || v === 'clip';
  /** Contains a running animation that lasts more than five seconds (or forever). */
  const scrollsForever = (el: Element): boolean =>
    el.getAnimations({ subtree: true }).some((a) => {
      if (a.playState !== 'running') return false;
      const d = a.effect?.getComputedTiming().activeDuration;
      return typeof d === 'number' && (!Number.isFinite(d) || d > 5000);
    });

  /** An HTML element, from any frame (`instanceof HTMLElement` is false across realms). */
  const isHtml = (el: Element): el is HTMLElement =>
    el.namespaceURI === 'http://www.w3.org/1999/xhtml';
  /**
   * Puts an element's style attribute back exactly as it was before a check changed its inline
   * style: removed when there was none (`null`), else the original text. Chromium writes an inline
   * style changed through `el.style` back to the attribute lazily, so a `removeAttribute` right
   * after such a change can be undone later, leaving an empty `style=""` the page never had.
   * Reading the attribute first writes the pending change, so the removal sticks.
   */
  const restoreStyleAttr = (el: Element, attr: string | null): void => {
    if (el.getAttribute('style') === attr) return;
    if (attr === null) el.removeAttribute('style');
    else el.setAttribute('style', attr);
  };

  /** How much a clipping box hides now, or undefined when it doesn't clip. */
  const clipMeasure = (el: HTMLElement, selector: string): ClipMeasure | undefined => {
    const cs = C.style(el);
    const cx = clips(cs.overflowX);
    const cy = clips(cs.overflowY);
    if (!cx && !cy) return undefined;
    return {
      id: idOf(el),
      selector,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      scrollWidth: cx ? el.scrollWidth : el.clientWidth,
      scrollHeight: cy ? el.scrollHeight : el.clientHeight,
      ellipsis: cs.textOverflow === 'ellipsis',
      nowrap: cs.whiteSpace === 'nowrap' || cs.getPropertyValue('text-wrap-mode') === 'nowrap',
      ...(Number.isFinite(parseFloat(cs.lineHeight))
        ? { lineHeight: parseFloat(cs.lineHeight) }
        : {}),
      boxHeight: el.getBoundingClientRect().height,
    };
  };

  /** The element's `::before` or `::after` draws text with words. */
  const generatedWords = (el: Element, which: '::before' | '::after'): boolean => {
    const pcs = C.view(el).getComputedStyle(el, which);
    const content = pcs.content;
    if (!content || content === 'none' || content === 'normal') return false;
    if (pcs.display === 'none' || pcs.visibility !== 'visible') return false;
    return hasWords(generatedText(content, (n) => el.getAttribute(n)));
  };
  /** Generated text (`::before`/`::after` content) with words, on the element itself. */
  const ownGeneratedWords = (el: Element): boolean =>
    generatedWords(el, '::before') || generatedWords(el, '::after');
  /** Elements looked at inside a clipping box for generated text. */
  const MAX_GENERATED_SCAN = 50;
  /** The box or one of its first descendants shows generated text with words. */
  const holdsGeneratedWords = (el: Element): boolean => {
    if (ownGeneratedWords(el)) return true;
    const inside = Array.from(el.querySelectorAll('*')).slice(0, MAX_GENERATED_SCAN);
    return inside.some((d) => H.isVisible(d) && ownGeneratedWords(d));
  };

  const clipping = (generatedOnly = false): ClipMeasure[] => {
    renderCache.clear();
    const out: ClipMeasure[] = [];
    // Composed (#198): boxes in open shadow roots and same-origin frames clip text too.
    for (const el of C.elements()) {
      if (!isHtml(el)) continue;
      if (el.matches('input, select, textarea, iframe, frame, video, canvas, img')) continue;
      if (el.closest('svg')) continue;
      const cs = C.style(el);
      if (!clips(cs.overflowX) && !clips(cs.overflowY)) continue;
      if (el.clientWidth <= 2 || el.clientHeight <= 2) continue;
      if (!isRendered(el) || !H.isVisible(el)) continue;
      if (generatedOnly ? hasVisibleText(el) || !holdsGeneratedWords(el) : !hasVisibleText(el))
        continue;
      // A marquee or ticker clips its moving content by design, and the content's position
      // changes between measurements; visual/motion-without-pause (2.2.2) reports it instead.
      // Chromium animates <marquee> internally, out of reach of getAnimations(), so it is named.
      if (el.localName === 'marquee' || C.closest(el, 'marquee') || scrollsForever(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const m = clipMeasure(el, selector);
      if (m) out.push(m);
    }
    return out;
  };

  const GENERATED_OFF = 'data-ca11y-generated-off';
  const GENERATED_OFF_CSS =
    `[${GENERATED_OFF}]::before,[${GENERATED_OFF}]::after,` +
    `[${GENERATED_OFF}] *::before,[${GENERATED_OFF}] *::after{content:none!important}`;
  const clipsWithoutGenerated = (ids: number[]): ClipMeasure[] => {
    const boxes = ids
      .map((id) => byId.get(id))
      .filter((el): el is HTMLElement => !!el && el.isConnected && isHtml(el));
    // The rule goes in each box's own root: its document (a frame has its own), or the open shadow
    // root it is in, which a document style sheet doesn't reach. The box's generated text and that
    // of everything inside it in the same root are turned off.
    const styles: Element[] = [];
    const sheets: { root: ShadowRoot; sheet: CSSStyleSheet }[] = [];
    for (const root of new Set(boxes.map((el) => C.root(el)))) {
      const doc = root.nodeType === 9 ? (root as Document) : (root.ownerDocument ?? document);
      if (root.nodeType !== 9) {
        try {
          const sheet = new (doc.defaultView ?? window).CSSStyleSheet();
          sheet.replaceSync(GENERATED_OFF_CSS);
          const shadow = root as ShadowRoot;
          shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
          sheets.push({ root: shadow, sheet });
          continue;
        } catch {
          // No constructable style sheets: a <style> element in the shadow root instead.
        }
      }
      const s = doc.createElement('style');
      s.textContent = GENERATED_OFF_CSS;
      (root.nodeType === 9 ? (doc.head ?? doc.documentElement) : root).appendChild(s);
      styles.push(s);
    }
    const out: ClipMeasure[] = [];
    try {
      for (const el of boxes) el.setAttribute(GENERATED_OFF, '');
      for (const el of boxes) {
        const selector = C.selector(el);
        const m = selector ? clipMeasure(el, selector) : undefined;
        if (m) out.push(m);
      }
    } finally {
      for (const el of boxes) el.removeAttribute(GENERATED_OFF);
      for (const s of styles) s.remove();
      for (const { root, sheet } of sheets)
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== sheet);
    }
    return out;
  };

  /** Has visible text of its own (not only in descendants). */
  const hasOwnVisibleText = (el: Element): boolean =>
    !SKIP_TEXT.has(el.tagName) && ownText(el).length > 0 && H.isVisible(el);

  const renderedTextIds = (): number[] => {
    renderCache.clear();
    const seen = new Set<number>();
    for (const el of C.elements()) {
      if (!hasOwnVisibleText(el) || !isRendered(el)) continue;
      // Stop at the first ancestor already added: its own ancestors are in the set too.
      for (let n: Element | null = el; n; n = C.parent(n)) {
        const id = idOf(n);
        if (seen.has(id)) break;
        seen.add(id);
      }
    }
    return [...seen];
  };

  /** Form controls whose text people type or read: not checkboxes, radios, sliders or pickers. */
  const TEXT_CONTROL =
    'textarea, select, button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])' +
    ':not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"])';

  const fontSizes = (max: number): FontMeasure[] => {
    renderCache.clear();
    const out: FontMeasure[] = [];
    const measured = new Map<Element, number>();
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (!isHtml(el) || el.closest('svg')) continue;
      const control = el.matches(TEXT_CONTROL);
      if (control ? !H.isVisible(el) : !hasOwnVisibleText(el)) continue;
      if (!isRendered(el)) continue;
      const fontSize = parseFloat(C.style(el).fontSize);
      if (!(fontSize > 0)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      let parent: number | undefined;
      for (let n = C.parent(el); n && parent === undefined; n = C.parent(n))
        parent = measured.get(n);
      const id = idOf(el);
      measured.set(el, id);
      out.push({
        id,
        selector,
        fontSize,
        ...(control ? { control: true as const } : {}),
        ...(parent !== undefined ? { parent } : {}),
      });
    }
    return out;
  };

  const intersect = (a: Box, b: Box): Box | undefined => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.width, b.x + b.width) - x;
    const h = Math.min(a.y + a.height, b.y + b.height) - y;
    return w > 0 && h > 0 ? { x, y, width: w, height: h } : undefined;
  };
  /**
   * A box from the element's own viewport (`getBoundingClientRect`, ranges) in top-page
   * coordinates: moved by its frames' offset and cut to where its frame shows it. Undefined when
   * the frame doesn't show that part.
   */
  const topPageBox = (el: Element, r: Box): Box | undefined => {
    const f = C.frame(el);
    const b: Box = { x: r.x + f.x, y: r.y + f.y, width: r.width, height: r.height };
    const shown = f.bounds ? intersect(b, f.bounds) : b;
    return shown && { ...shown, x: shown.x + window.scrollX, y: shown.y + window.scrollY };
  };
  /** The top document's `<html>` and `<body>`: where composed walks up the page stop. */
  const isTopRoot = (el: Element) => el === document.body || el === document.documentElement;
  /** A frame's own `<html>` or `<body>`: passed over (the frame's bounds already cut its content). */
  const isFrameRoot = (el: Element) => el.localName === 'html' || el.localName === 'body';

  /**
   * Nearest composed ancestor (or self) that clips or scrolls its content, excluding the viewport,
   * in page coordinates.
   */
  const clipBoxOf = (el: Element): Box | undefined => {
    for (let n: Element | null = el; n && !isTopRoot(n); n = C.parent(n)) {
      if (isFrameRoot(n)) continue;
      const cs = C.style(n);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')
        return topPageBox(n, n.getBoundingClientRect()) ?? { x: 0, y: 0, width: 0, height: 0 };
    }
    return undefined;
  };
  const fixedCache = new Map<Element, boolean>();
  const inFixed = (el: Element | null): boolean => {
    if (!el || isTopRoot(el)) return false;
    const c = fixedCache.get(el);
    if (c !== undefined) return c;
    const p = C.style(el).position;
    const v = p === 'fixed' || p === 'sticky' || inFixed(C.parent(el));
    fixedCache.set(el, v);
    return v;
  };
  const ancestorIds = (el: Element): number[] => {
    const out: number[] = [];
    for (let n = C.parent(el); n && !isTopRoot(n); n = C.parent(n)) out.push(idOf(n));
    return out;
  };
  /** Boxes of the element's own visible text nodes' line fragments, in page coordinates. */
  const ownTextRects = (el: Element, texts: Text[], clip: Box | undefined): Box[] => {
    const rects: Box[] = [];
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 1 || r.height < 1) continue;
        const b = topPageBox(el, r);
        const c = b && clip ? intersect(b, clip) : b;
        if (c) rects.push(c);
      }
    }
    return rects;
  };

  const POPUP_ROLES =
    '[role="listbox"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="tooltip"], ' +
    '[role="tree"], [role="grid"]';
  /** True when a control with `aria-expanded="true"` opens this element (`aria-controls`). */
  const openedByControl = (el: Element): boolean => {
    if (!el.id) return false;
    try {
      const sel = `[aria-expanded="true"][aria-controls~="${H.escape(el.id)}"]`;
      return !!C.root(el).querySelector(sel);
    } catch {
      return false;
    }
  };
  /**
   * The open popup an element is drawn in, or undefined for page content: the nearest absolutely
   * or fixed positioned ancestor (or the element) that is a listbox, menu, dialog, tooltip, tree
   * or grid, an open popover, or what an expanded control opens. A popup laid over the page is
   * meant to cover it, so the overlap checks don't compare the two.
   */
  const popupLayer = (el: Element): number | undefined => {
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const position = C.style(n).position;
      if (position !== 'absolute' && position !== 'fixed') continue;
      if (n.matches(POPUP_ROLES) || popoverOpen(n) === true || openedByControl(n)) return idOf(n);
    }
    return undefined;
  };
  const withLayer = (box: TextBox, el: Element): TextBox => {
    const layer = popupLayer(el);
    return layer === undefined ? box : { ...box, layer };
  };

  const textBoxes = (maxText: number, maxControls: number): TextBox[] => {
    renderCache.clear();
    fixedCache.clear();
    const out: TextBox[] = [];
    // Composed (#212): text in open shadow roots and same-origin frames is laid out too. Text
    // directly in <body> first, as a tree walk would find it.
    const composed = C.elements();
    let count = 0;
    for (const el of [document.body, ...composed]) {
      if (count >= maxText) break;
      if (SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      const texts = ownText(el);
      if (!texts.length) continue;
      if (!isRendered(el) || inFixed(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const rects = ownTextRects(el, texts, clipBoxOf(el));
      if (!rects.length) continue;
      count++;
      out.push(
        withLayer({ id: idOf(el), selector, kind: 'text', rects, ancestors: ancestorIds(el) }, el),
      );
    }
    let controls = 0;
    for (const el of composed) {
      if (controls >= maxControls) break;
      if (!el.matches(INTERACTIVE)) continue;
      if (!isRendered(el) || inFixed(el) || !H.isVisible(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const clip = clipBoxOf(C.parent(el) ?? el);
      // One box per line fragment: an inline link that wraps onto a second line has a bounding box
      // spanning both lines' full width, which would "overlap" the text beside it on each line.
      const rects = Array.from(el.getClientRects())
        .filter((r) => r.width >= 1 && r.height >= 1)
        .map((r) => {
          const b = topPageBox(el, r);
          return b && clip ? intersect(b, clip) : b;
        })
        .filter((c): c is Box => !!c);
      if (!rects.length) continue;
      controls++;
      out.push(
        withLayer(
          { id: idOf(el), selector, kind: 'control', rects, ancestors: ancestorIds(el) },
          el,
        ),
      );
    }
    return out;
  };

  /** Elements looked at for generated text boxes, so a very large page stays quick. */
  const MAX_GENERATED_LOOKS = 3_000;
  /**
   * Where an element's `::before` or `::after` draws its text, in page coordinates and cut to the
   * box that clips it. A positioned pseudo-element has a box of its own (`generatedBox`); text in
   * the flow fills the element, whose line fragments are used when it is inline. A block with a
   * fixed size lets its text run past its edge (overflow visible), as far as its scrollable
   * overflow reaches, so that part counts too.
   */
  const generatedTextRects = (el: HTMLElement, which: '::before' | '::after'): Box[] => {
    const pcs = C.view(el).getComputedStyle(el, which);
    if (pcs.position === 'fixed') return [];
    let boxes: Box[];
    if (pcs.position === 'absolute') {
      const b = generatedBox(el, which);
      boxes = b ? [b] : [];
    } else if (C.style(el).display === 'inline') {
      boxes = Array.from(el.getClientRects());
    } else {
      const r = el.getBoundingClientRect();
      boxes = [
        {
          x: r.x,
          y: r.y,
          width: Math.max(r.width, el.clientLeft + el.scrollWidth),
          height: Math.max(r.height, el.clientTop + el.scrollHeight),
        },
      ];
    }
    const clip = clipBoxOf(el);
    return boxes
      .filter((b) => b.width >= 1 && b.height >= 1)
      .map((b) => {
        const t = topPageBox(el, b);
        return t && clip ? intersect(t, clip) : t;
      })
      .filter((b): b is Box => !!b);
  };
  const generatedTextBoxes = (max: number): TextBox[] => {
    renderCache.clear();
    fixedCache.clear();
    const out: TextBox[] = [];
    let looked = 0;
    for (const el of C.elements()) {
      if (out.length >= max || looked >= MAX_GENERATED_LOOKS) break;
      if (!isHtml(el) || SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      if (el.matches(INTERACTIVE) || ownText(el).length) continue;
      looked++;
      const parts = (['::before', '::after'] as const).filter((w) => generatedWords(el, w));
      if (!parts.length) continue;
      if (!H.isVisible(el) || !isRendered(el) || inFixed(el) || hasVisibleText(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const rects = parts.flatMap((w) => generatedTextRects(el, w));
      if (!rects.length) continue;
      out.push(
        withLayer(
          {
            id: idOf(el),
            selector,
            kind: 'text',
            rects,
            ancestors: ancestorIds(el),
            generated: true,
          },
          el,
        ),
      );
    }
    return out;
  };

  const SPACING_PROPS = ['letter-spacing', 'word-spacing', 'line-height'] as const;
  /** Tops of the element's own text lines, in its viewport, sorted, one per line. */
  const lineTops = (el: Element, texts: Text[]): number[] => {
    const tops: number[] = [];
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects()))
        if (r.width >= 1 && r.height >= 1) tops.push(r.top);
    }
    tops.sort((a, b) => a - b);
    // Fragments of one line share their top (to within a pixel or two).
    return tops.filter((t, i) => i === 0 || t - (tops[i - 1] as number) > 2);
  };
  const inlineSpacing = (max: number): InlineSpacingMeasure[] => {
    renderCache.clear();
    const out: InlineSpacingMeasure[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (!isHtml(el) || !el.hasAttribute('style')) continue;
      const inline = el.style;
      const props = SPACING_PROPS.filter((p) => inline.getPropertyPriority(p) === 'important');
      if (!props.length || !hasOwnVisibleText(el) || !isRendered(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const cs = C.style(el);
      const fontSize = parseFloat(cs.fontSize);
      if (!(fontSize > 0)) continue;
      const tops = lineTops(el, ownText(el));
      for (const property of props) {
        const value = cs.getPropertyValue(property);
        let used: number;
        if (property !== 'line-height') used = value === 'normal' ? 0 : parseFloat(value);
        else if (value !== 'normal') used = parseFloat(value);
        else {
          // `normal` has no computed length: the distance between lines is the used value.
          const gaps = tops.slice(1).map((t, i) => t - (tops[i] as number));
          used = gaps.length ? Math.min(...gaps) : NaN;
        }
        if (!Number.isFinite(used)) continue;
        out.push({
          id: idOf(el),
          selector,
          property,
          declared: inline.getPropertyValue(property),
          fontSize,
          used,
          lines: tops.length,
        });
      }
    }
    return out;
  };

  /** Not running text: a paragraph-like block inside one of these isn't given paragraph spacing. */
  const NOT_PROSE =
    'nav, menu, table, pre, code, button, a, label, summary, select, textarea, ' +
    '[role="navigation"], [role="menu"], [role="menubar"], [role="listbox"], [role="tablist"], ' +
    '[role="tree"], [role="treegrid"], [role="grid"], [role="table"], [role="toolbar"], ' +
    '[contenteditable]:not([contenteditable="false"])';
  const BLOCK_PARENT = new Set(['block', 'list-item', 'flow-root']);
  const paragraphCandidates = (max: number): ParagraphCandidate[] => {
    renderCache.clear();
    fixedCache.clear();
    const out: ParagraphCandidate[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (!isHtml(el) || (el.localName !== 'div' && el.localName !== 'li')) continue;
      const texts = ownText(el);
      if (!texts.length || !H.isVisible(el) || !isRendered(el) || inFixed(el)) continue;
      const parent = C.parent(el);
      if (!parent) continue;
      const cs = C.style(el);
      const blockFlow =
        (cs.display === 'block' || cs.display === 'list-item') &&
        BLOCK_PARENT.has(C.style(parent).display) &&
        Array.from(el.children).every((c) => {
          const d = C.style(c).display;
          return d.startsWith('inline') || d === 'contents' || d === 'none';
        });
      out.push({
        id: idOf(el),
        tag: el.localName === 'li' ? 'li' : 'div',
        parent: idOf(parent),
        lines: lineTops(el, texts).length,
        blockFlow,
        excluded: !!C.closest(el, NOT_PROSE),
        marginBottom: parseFloat(cs.marginBottom) || 0,
        fontSize: parseFloat(cs.fontSize) || 0,
      });
    }
    return out;
  };
  const paragraphAttrs = new Map<HTMLElement, string | null>();
  const setParagraphSpacing = (ids: number[] | null) => {
    for (const [el, attr] of paragraphAttrs) restoreStyleAttr(el, attr);
    paragraphAttrs.clear();
    for (const id of ids ?? []) {
      const el = byId.get(id);
      if (!el || !el.isConnected || !isHtml(el)) continue;
      if (!paragraphAttrs.has(el)) paragraphAttrs.set(el, el.getAttribute('style'));
      el.style.setProperty('margin-bottom', '2em', 'important');
    }
  };

  const element = (id: number): Element | undefined => byId.get(id);

  const EXEMPT_2D =
    'table, pre, code, [role="grid"], [role="table"], [role="treegrid"], [role="toolbar"], [role="application"], math';
  const MEDIA = 'img, svg, canvas, video, iframe, object, embed, map, picture, [role="img"]';

  const isVerticalMode = (wm: string): boolean =>
    wm.startsWith('vertical') || wm.startsWith('sideways');
  /** How a box lays out its children: a flex row that doesn't wrap, a grid, or anything else. */
  const layoutOf = (cs: CSSStyleDeclaration): CulpritStyle['layout'] =>
    cs.display.includes('flex') &&
    !cs.flexDirection.startsWith('column') &&
    cs.flexWrap === 'nowrap'
      ? 'flex-row-nowrap'
      : cs.display.includes('grid')
        ? 'grid'
        : 'other';
  /** What sets a culprit's size, for the fix text (#197). */
  const culpritStyle = (
    el: Element,
    cs: CSSStyleDeclaration,
    parent: Element | null,
  ): CulpritStyle => {
    const out: CulpritStyle = {
      width: cs.width,
      minWidth: cs.minWidth,
      nowrap:
        cs.whiteSpace === 'nowrap' ||
        cs.whiteSpace === 'pre' ||
        cs.getPropertyValue('text-wrap-mode') === 'nowrap',
      media: el.matches(MEDIA),
      formField: el.matches('input, select, textarea, label'),
      layout: layoutOf(cs),
    };
    if (parent) {
      const layout = layoutOf(C.style(parent));
      const selector = layout === 'other' ? undefined : C.selector(parent);
      if (selector) out.parent = { id: idOf(parent), selector, layout };
    }
    return out;
  };

  const reflow = (): ReflowMeasure => {
    renderCache.clear();
    const de = document.documentElement;
    const vw = de.clientWidth;
    const vh = de.clientHeight;
    const scrollWidth = Math.max(de.scrollWidth, document.body.scrollWidth);
    const scrollHeight = Math.max(de.scrollHeight, document.body.scrollHeight);
    // The principal writing mode comes from the body in HTML (CSS Writing Modes, section 8).
    const vertical = isVerticalMode(getComputedStyle(document.body ?? de).writingMode);
    const culprits: ReflowCulprit[] = [];
    const scrollers: ReflowScroller[] = [];
    /** Composed parent below body: a shadow root's host counts as its parent. */
    const up = (el: Element): Element | null => {
      const p = C.parent(el);
      return p && p !== document.body && p !== de ? p : null;
    };
    const containedCache = new Map<Element, boolean>();
    /**
     * True when an ancestor below body contains overflow along the page's scroll bar under test
     * (scrolls or clips): sideways for horizontal pages, downwards for vertical ones.
     */
    const contained = (el: Element | null): boolean => {
      if (!el) return false;
      const c = containedCache.get(el);
      if (c !== undefined) return c;
      const cs = C.style(el);
      const v = (vertical ? cs.overflowY : cs.overflowX) !== 'visible' || contained(up(el));
      containedCache.set(el, v);
      return v;
    };
    /** Past the right edge (horizontal pages) or the bottom edge (vertical pages, #197). */
    const overflowsEnd = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return vertical
        ? r.height > 0 && r.width > 0 && r.bottom + window.scrollY > vh + 1
        : r.width > 0 && r.right + window.scrollX > vw + 1;
    };
    /**
     * The region is exempt content itself, or exempt content inside it is wider than the region
     * (#197): a small table or an icon in a row of cards doesn't make the cards two-dimensional.
     */
    const exemptScroller = (el: HTMLElement): boolean => {
      if (el.matches(`${EXEMPT_2D}, ${MEDIA}`)) return true;
      const limit = el.clientWidth + 1;
      return Array.from(el.querySelectorAll(`${EXEMPT_2D}, ${MEDIA}`)).some(
        (d) => Math.max(d.getBoundingClientRect().width, d.scrollWidth) > limit,
      );
    };
    // Composed (#197): the top document and open shadow roots, so a wide element inside a web
    // component is named instead of its host (or missed when the host fits). Frames scroll their
    // own content and are left out.
    for (const el of C.elements()) {
      if (el.ownerDocument !== document) continue;
      const cs = C.style(el);
      // Vertical pages scroll sideways by design: regions that do too are not asked about.
      if (
        !vertical &&
        isHtml(el) &&
        (cs.overflowX === 'auto' || cs.overflowX === 'scroll') &&
        el.scrollWidth > el.clientWidth + 1 &&
        el.clientWidth > 2 &&
        isRendered(el) &&
        !el.matches('textarea, select')
      ) {
        const selector = C.selector(el);
        if (selector)
          scrollers.push({
            id: idOf(el),
            selector,
            box: pageBox(el.getBoundingClientRect()),
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            // Vertical text that fits the height reads by scrolling sideways: one direction (#197).
            exempt: exemptScroller(el) || (isVerticalMode(cs.writingMode) && el.clientHeight <= vh),
            buttons: nearbyButtons(el, up),
          });
      }
      if (cs.position === 'fixed' || !H.isVisible(el) || !isRendered(el)) continue;
      if (!overflowsEnd(el) || contained(up(el))) continue;
      const parent = up(el);
      if (parent && overflowsEnd(parent)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const kind = C.closest(el, EXEMPT_2D)
        ? 'exempt'
        : C.closest(el, MEDIA)
          ? 'media'
          : !vertical && isVerticalMode(cs.writingMode)
            ? 'vertical'
            : 'content';
      culprits.push({
        id: idOf(el),
        selector,
        box: pageBox(el.getBoundingClientRect()),
        tag: el.tagName.toLowerCase(),
        kind,
        style: culpritStyle(el, cs, parent),
      });
    }
    return {
      viewportWidth: vw,
      scrollWidth,
      culprits,
      scrollers,
      writingMode: vertical ? 'vertical' : 'horizontal',
      viewportHeight: vh,
      scrollHeight,
    };
  };

  const BUTTONS = 'button, [role="button"]';
  const MAX_CAROUSEL_BUTTONS = 6;
  /** A button's name for matching "previous" and "next": aria-label, text or title. */
  const buttonName = (b: Element): string =>
    [b.getAttribute('aria-label'), b.textContent, b.getAttribute('title')]
      .map((v) => (v ?? '').replace(/\s+/g, ' ').trim())
      .find(Boolean)
      ?.slice(0, 80) ?? '';
  /**
   * Buttons that may move a scrolling region: those whose `aria-controls` names it, else the
   * buttons in its nearest ancestor (up to three levels) that has any.
   */
  const nearbyButtons = (
    el: Element,
    up: (el: Element) => Element | null,
  ): { id: number; name: string }[] => {
    const found = new Map<Element, string>();
    const add = (b: Element) => {
      if (found.size >= MAX_CAROUSEL_BUTTONS || found.has(b)) return;
      if (isRendered(b) && H.isVisible(b)) found.set(b, buttonName(b));
    };
    if (el.id)
      for (const b of Array.from(C.root(el).querySelectorAll(`[aria-controls]`)))
        if (
          b.matches(BUTTONS) &&
          (b.getAttribute('aria-controls') ?? '').split(' ').includes(el.id)
        )
          add(b);
    let n: Element | null = el;
    for (let i = 0; i < 3 && found.size === 0; i++) {
      n = n ? up(n) : null;
      if (!n) break;
      for (const b of Array.from(n.querySelectorAll(BUTTONS))) add(b);
    }
    return [...found].map(([b, name]) => ({ id: idOf(b), name }));
  };

  /** Links, buttons and form controls compared between the wide and the 320 px layout (F102). */
  const CONTENT_ITEMS =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], ' +
    '[role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], ' +
    '[role="switch"], [role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const FORM_CONTROL =
    'input, select, textarea, [role="checkbox"], [role="radio"], [role="switch"], ' +
    '[role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const REGION =
    'nav, header, footer, aside, form, main, dialog, [role="navigation"], [role="banner"], ' +
    '[role="contentinfo"], [role="complementary"], [role="search"], [role="dialog"], ' +
    '[role="main"], [role="region"]';
  const squash = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();
  /** A label's text without the text of the control inside it (a select's options). */
  const labelText = (label: Element): string => {
    const copy = label.cloneNode(true) as Element;
    for (const c of Array.from(copy.querySelectorAll('select, textarea, input, option')))
      c.remove();
    return squash(copy.textContent);
  };
  /** A short accessible name: aria-label, aria-labelledby, labels, text, alt, value, title. */
  const itemName = (el: Element): string => {
    const aria = squash(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const root = C.root(el);
      const text = squash(
        by
          .split(' ')
          .filter(Boolean)
          .map((id) => root.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (text) return text;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels?.length) {
      const text = squash(Array.from(labels).map(labelText).join(' '));
      if (text) return text;
    }
    if (!el.matches('select, textarea, input')) {
      const text = squash(el.textContent);
      if (text) return text;
      const alt = squash(el.querySelector('img[alt]')?.getAttribute('alt'));
      if (alt) return alt;
    } else if (el.matches('input[type="submit"], input[type="button"], input[type="reset"]')) {
      const value = squash((el as HTMLInputElement).value);
      if (value) return value;
    }
    return squash(el.getAttribute('title')) || squash(el.getAttribute('placeholder'));
  };
  const isToggle = (el: Element): boolean => {
    if (el.matches('[aria-expanded="false"], [popovertarget], [commandfor]')) return true;
    const details = el.parentElement;
    return (
      el.localName === 'summary' &&
      details?.localName === 'details' &&
      !(details as HTMLDetailsElement).open
    );
  };
  const contentItems = (max: number): ContentItem[] => {
    renderCache.clear();
    const out: ContentItem[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !isHtml(el) || !el.matches(CONTENT_ITEMS)) continue;
      if (C.closest(el, '[aria-hidden="true"]')) continue;
      if (!isRendered(el) || !H.isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      // Moved off the page (a skip link at left: -9999px) or a 1px visually hidden box.
      if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) continue;
      if (r.width <= 2 && r.height <= 2) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const full = itemName(el);
      // The resolved URL; the engine keeps only real destinations (linkTarget, #197).
      const raw = el.localName === 'a' ? el.getAttribute('href') : null;
      const href = raw && raw.trim() !== '#' ? (el as HTMLAnchorElement).href : undefined;
      const parent = C.parent(el);
      const region = parent ? C.closest(parent, REGION) : null;
      out.push({
        id: idOf(el),
        selector,
        kind: el.matches(FORM_CONTROL)
          ? 'control'
          : el.matches('a[href], [role="link"]')
            ? 'link'
            : 'button',
        name: full.slice(0, 200).toLowerCase(),
        label: full.slice(0, 80),
        ...(href ? { href } : {}),
        ...(C.closest(el, 'nav, [role="navigation"]') ? { nav: true as const } : {}),
        ...(isToggle(el) ? { toggle: true as const } : {}),
        region: (region && C.selector(region)) || 'body',
      });
    }
    return out;
  };

  const click = (id: number): boolean => {
    const el = byId.get(id) as HTMLElement | undefined;
    if (!el || !el.isConnected || typeof el.click !== 'function') return false;
    el.click();
    return true;
  };
  const popoverOpen = (el: Element | null | undefined): boolean | undefined => {
    if (!el) return undefined;
    try {
      return el.matches(':popover-open') || (el.localName === 'dialog' && el.hasAttribute('open'));
    } catch {
      return undefined;
    }
  };
  const toggleOpen = (id: number): boolean | undefined => {
    const el = byId.get(id);
    if (!el) return undefined;
    if (el.localName === 'summary' && el.parentElement?.localName === 'details')
      return (el.parentElement as HTMLDetailsElement).open;
    const target = el.getAttribute('popovertarget') ?? el.getAttribute('commandfor');
    if (target) return popoverOpen(C.root(el).getElementById(target));
    const expanded = el.getAttribute('aria-expanded');
    return expanded === null ? undefined : expanded === 'true';
  };
  const scrollLeftOf = (id: number): number | undefined => {
    const el = byId.get(id);
    return el ? el.scrollLeft : undefined;
  };
  const setScrollLeft = (id: number, left: number) =>
    byId.get(id)?.scrollTo({ left, behavior: 'instant' });

  const viewBox = (r: DOMRect): Box => ({ x: r.left, y: r.top, width: r.width, height: r.height });
  const clipTo = (b: Box, clip: Box | undefined): Box | undefined =>
    clip ? intersect(b, clip) : b;
  const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };
  const MAX_FIXED_ITEMS = 200;
  /** Text lines and controls in a fixed element, each cut by the boxes around it that clip. */
  const fixedItems = (root: Element): FixedItem[] => {
    const items: FixedItem[] = [];
    const visit = (el: Element, outer: Box | undefined) => {
      if (items.length >= MAX_FIXED_ITEMS || !isHtml(el)) return;
      const cs = C.style(el);
      if (cs.display === 'none' || el.getAttribute('aria-hidden') === 'true') return;
      // People can scroll this box to reach what is past its edge.
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return;
      const shown = isRendered(el) && H.isVisible(el);
      const own =
        cs.overflowX !== 'visible' || cs.overflowY !== 'visible'
          ? (clipTo(viewBox(el.getBoundingClientRect()), outer) ?? NOTHING)
          : outer;
      if (shown) {
        const selector = C.selector(el) ?? '';
        if (el !== root && el.matches(INTERACTIVE)) {
          const b = clipTo(viewBox(el.getBoundingClientRect()), outer);
          if (b) items.push({ selector, kind: 'control', box: b });
        }
        for (const t of ownText(el)) {
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of Array.from(range.getClientRects())) {
            if (r.width < 1 || r.height < 1) continue;
            const b = clipTo(viewBox(r), own);
            if (b) items.push({ selector, kind: 'text', box: b });
          }
        }
      }
      if (el.shadowRoot) for (const c of Array.from(el.shadowRoot.children)) visit(c, own);
      for (const c of Array.from(el.children)) visit(c, own);
    };
    visit(root, undefined);
    return items;
  };
  /** The nearest composed ancestor whose computed `position` is fixed or sticky, if any. */
  const pinnedAncestor = (el: Element, positions: readonly string[]): boolean => {
    for (let p = C.parent(el); p; p = C.parent(p))
      if (positions.includes(C.style(p).position)) return true;
    return false;
  };
  const fixedElements = (max: number): FixedMeasure[] => {
    renderCache.clear();
    const out: FixedMeasure[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !isHtml(el)) continue;
      const cs = C.style(el);
      if (cs.position !== 'fixed' || pinnedAncestor(el, ['fixed'])) continue;
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
      if (!isRendered(el) || !H.isVisible(el) || C.closest(el, '[aria-hidden="true"]')) continue;
      // A ticker moves its text past the edge on purpose; 2.2.2 covers it.
      if (C.closest(el, 'marquee') || el.querySelector('marquee') || scrollsForever(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      out.push({
        id: idOf(el),
        selector,
        box: viewBox(el.getBoundingClientRect()),
        items: fixedItems(el),
      });
    }
    return out;
  };

  /** Scrolls vertically now: `overflow-y: auto | scroll` with more content than room. */
  const scrollsY = (el: Element, cs: CSSStyleDeclaration): boolean =>
    (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
  /** Where a vertical scroller shows its content: its padding box inset by the padding. */
  const contentEdges = (el: Element, cs: CSSStyleDeclaration) => {
    const r = el.getBoundingClientRect();
    const top = r.top + el.clientTop + (parseFloat(cs.paddingTop) || 0);
    return {
      top,
      bottom: r.top + el.clientTop + el.clientHeight - (parseFloat(cs.paddingBottom) || 0),
    };
  };
  const tallFixedElements = (max: number): TallFixedMeasure[] => {
    renderCache.clear();
    const out: TallFixedMeasure[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !isHtml(el)) continue;
      const cs = C.style(el);
      if (cs.position !== 'fixed' || pinnedAncestor(el, ['fixed'])) continue;
      if (!isRendered(el) || !H.isVisible(el) || C.closest(el, '[aria-hidden="true"]')) continue;
      if (C.closest(el, 'marquee') || el.querySelector('marquee') || scrollsForever(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const items: FixedItem[] = [];
      const scrollers: TallFixedMeasure['scrollers'] = [];
      const visit = (node: Element, outer: Box | undefined) => {
        if (items.length >= MAX_FIXED_ITEMS || !isHtml(node)) return;
        const ns = C.style(node);
        if (ns.display === 'none' || node.getAttribute('aria-hidden') === 'true') return;
        const shown = isRendered(node) && H.isVisible(node);
        // People can scroll this box to bring its content into view: measure where it shows it.
        if (scrollsY(node, ns)) {
          const sel = C.selector(node);
          if (shown && sel && hasVisibleText(node))
            scrollers.push({ selector: sel, ...contentEdges(node, ns) });
          return;
        }
        const own =
          ns.overflowX !== 'visible' || ns.overflowY !== 'visible'
            ? (clipTo(viewBox(node.getBoundingClientRect()), outer) ?? NOTHING)
            : outer;
        if (shown) {
          const sel = C.selector(node) ?? '';
          if (node !== el && node.matches(INTERACTIVE)) {
            const b = clipTo(viewBox(node.getBoundingClientRect()), outer);
            if (b) items.push({ selector: sel, kind: 'control', box: b });
          }
          for (const t of ownText(node)) {
            const range = document.createRange();
            range.selectNodeContents(t);
            for (const r of Array.from(range.getClientRects())) {
              if (r.width < 1 || r.height < 1) continue;
              const b = clipTo(viewBox(r), own);
              if (b) items.push({ selector: sel, kind: 'text', box: b });
            }
          }
        }
        if (node.shadowRoot) for (const c of Array.from(node.shadowRoot.children)) visit(c, own);
        for (const c of Array.from(node.children)) visit(c, own);
      };
      visit(el, undefined);
      out.push({
        id: idOf(el),
        selector,
        box: viewBox(el.getBoundingClientRect()),
        items,
        scrollers,
      });
    }
    return out;
  };

  const DIALOG_LIKE = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  /** Sticky to a scrolling box inside the page, not to the viewport. */
  const stickyInScroller = (el: Element): boolean => {
    for (let p = C.parent(el); p && p !== document.body; p = C.parent(p)) {
      const cs = C.style(p);
      if (
        /^(auto|scroll|hidden)$/.test(cs.overflowX) ||
        /^(auto|scroll|hidden)$/.test(cs.overflowY)
      )
        return true;
    }
    return false;
  };
  const pinnedBars = (): PinnedBar[] => {
    renderCache.clear();
    const out: PinnedBar[] = [];
    for (const el of C.elements()) {
      if (el.ownerDocument !== document || !isHtml(el)) continue;
      const position = C.style(el).position;
      if (position !== 'fixed' && position !== 'sticky') continue;
      if (pinnedAncestor(el, ['fixed', 'sticky'])) continue;
      if (el.matches(DIALOG_LIKE) || popoverOpen(el)) continue;
      if (!isRendered(el) || !H.isVisible(el)) continue;
      if (position === 'sticky' && stickyInScroller(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const r = el.getBoundingClientRect();
      out.push({
        selector,
        position,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        left: r.left,
        right: r.right,
        height: r.height,
      });
    }
    return out;
  };

  /** Size of a control as the browser draws it with no author styles (SC 2.5.8 exception). */
  const uaSizeCache = new Map<string, { w: number; h: number }>();
  const uaSize = (el: Element): { w: number; h: number } | undefined => {
    if (!el.matches('input, select')) return undefined;
    const key = `${el.tagName}:${(el as HTMLInputElement).type ?? ''}`;
    const hit = uaSizeCache.get(key);
    if (hit) return hit;
    const host = document.createElement('div');
    host.setAttribute('style', 'all: initial; position: absolute; left: -9999px; top: 0;');
    const root = host.attachShadow({ mode: 'open' });
    const probe = document.createElement(el.tagName.toLowerCase());
    // Not `instanceof`: an input in a frame belongs to the frame's realm (#562).
    if (el.localName === 'input') probe.setAttribute('type', (el as HTMLInputElement).type);
    root.appendChild(probe);
    document.body.appendChild(host);
    const r = probe.getBoundingClientRect();
    host.remove();
    const size = { w: r.width, h: r.height };
    uaSizeCache.set(key, size);
    return size;
  };

  const IMPLIED_ROLE: Record<string, string> = {
    a: 'link',
    button: 'button',
    summary: 'button',
    select: 'combobox',
    textarea: 'textbox',
  };
  const INPUT_ROLE: Record<string, string> = {
    checkbox: 'checkbox',
    radio: 'radio',
    button: 'button',
    submit: 'button',
    reset: 'button',
    image: 'button',
    range: 'slider',
  };
  const roleOf = (el: Element): string | undefined => {
    const explicit = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0];
    if (explicit) return explicit;
    if (el.localName === 'input') return INPUT_ROLE[(el as HTMLInputElement).type] ?? 'textbox';
    return IMPLIED_ROLE[el.localName];
  };
  /** A simple accessible name, enough to tell two controls apart (not the full algorithm). */
  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = by
        .split(/\s+/)
        .map((ref) => (ref ? (el.ownerDocument.getElementById(ref)?.textContent ?? '') : ''))
        .join(' ')
        .trim();
      if (text) return text;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length)
      return Array.from(labels)
        .map((l) => l.textContent ?? '')
        .join(' ')
        .trim();
    const text = (el.textContent ?? '').trim();
    if (text) return text;
    const alt = el.querySelector('img[alt]')?.getAttribute('alt')?.trim();
    return alt || el.getAttribute('title')?.trim() || '';
  };
  const hrefOf = (el: Element): string | undefined => {
    if (el.localName !== 'a') return undefined;
    const raw = (el.getAttribute('href') ?? '').trim();
    if (!raw || raw.startsWith('#') || /^(?:javascript|data|vbscript):/i.test(raw))
      return undefined;
    return (el as HTMLAnchorElement).href;
  };
  /** Inline formatting a plain link or button may hold and still be "just text". */
  const PLAIN_CHILD = new Set(['span', 'b', 'strong', 'i', 'em']);
  const isPlainText = (el: Element): boolean =>
    el.matches('a[href], button, summary') &&
    !el.hasAttribute('role') &&
    Array.from(el.querySelectorAll('*')).every((c) => PLAIN_CHILD.has(c.localName)) &&
    !!(el.textContent ?? '').trim();
  /**
   * SC 2.5.8 tier (#207): which plain targets are drawn at exactly the size the browser gives
   * their text with no author styles. Each gets a copy without `style`, `class` or `id`, laid out
   * in one shadow root (no page style sheet applies there) with only the font family it
   * inherits, all at once so the page is laid out a single time. Returns the ids that match.
   */
  const defaultSized = (els: Element[]): Set<number> => {
    const out = new Set<number>();
    if (!els.length) return out;
    const host = document.createElement('div');
    host.setAttribute('style', 'all: initial; position: absolute; left: -99999px; top: 0;');
    const root = host.attachShadow({ mode: 'open' });
    const copies: [Element, Element][] = [];
    for (const el of els) {
      const copy = el.cloneNode(true) as Element;
      for (const n of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
        n.removeAttribute('style');
        n.removeAttribute('class');
        n.removeAttribute('id');
      }
      const wrap = document.createElement('div');
      const family = el.parentElement ? C.style(el.parentElement).fontFamily : '';
      if (family) wrap.style.fontFamily = family;
      wrap.appendChild(copy);
      root.appendChild(wrap);
      copies.push([el, copy]);
    }
    document.documentElement.appendChild(host);
    for (const [el, copy] of copies) {
      const a = el.getBoundingClientRect();
      const b = copy.getBoundingClientRect();
      if (Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5)
        out.add(idOf(el));
    }
    host.remove();
    return out;
  };
  const usableTarget = (el: Element): boolean => {
    if (!H.isVisible(el) || !isRendered(el)) return false;
    // Composed: a web component's content is hidden with its host.
    if (C.closest(el, '[aria-hidden="true"], [inert]')) return false;
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  /** The label of a checkbox or radio people can't see, when the label is what is drawn. */
  const hiddenControlLabels = (): Map<Element, Element> => {
    const out = new Map<Element, Element>();
    for (const input of Array.from(
      document.body.querySelectorAll('input[type="checkbox"], input[type="radio"]'),
    )) {
      if ((input as HTMLInputElement).disabled || usableTarget(input)) continue;
      if (input.closest('[aria-hidden="true"], [inert]')) continue;
      const label = Array.from((input as HTMLInputElement).labels ?? []).find(usableTarget);
      if (label && !out.has(label)) out.set(label, input);
    }
    return out;
  };

  /** Has a link, button, control or keyboard-focusable element inside, open shadow roots too. */
  const holdsControl = (el: Element): boolean =>
    S.elements(el, `${INTERACTIVE}, label, [tabindex]:not([tabindex^="-"])`).length > 0;
  /**
   * Elements `markClickListeners` marked that are none of the targets found by role or tag
   * (#207): not inside a link, button, control or label (that target is measured instead), not
   * holding one (a listener on a wrapper is often delegation to what it holds), drawn, and
   * undersized. A large listener-only element passes on its own and would only make others fail
   * on an unproven neighbor, so it is left out.
   */
  const listenerTargets = (known: Set<Element>): Element[] => {
    const marked = window.__ca11yClickListened;
    if (!marked) return [];
    const out: Element[] = [];
    for (const el of marked) {
      if (known.has(el) || !el.isConnected || el.ownerDocument !== document) continue;
      if (el.localName === 'label' || C.closest(el, `${INTERACTIVE}, label`)) continue;
      if (holdsControl(el) || !usableTarget(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 24 && r.height >= 24) continue;
      out.push(el);
    }
    return out;
  };

  /** Most children a parent's click listener acts on taken as targets per measurement (#562). */
  const MAX_DELEGATED = 60;
  /** Children of one parent examined at most (#562). */
  const MAX_DELEGATED_KIDS = 200;
  /**
   * Children a parent's own click listener acts on (#562): for each parent `markClickListeners`
   * kept (`__ca11yClickDelegates`; never `<html>`, `<body>` or `document`), its element children
   * that have no listener of their own, aren't links, buttons, controls or labels and hold none,
   * are drawn, and look like separate actions (`delegatedKinds`: an action attribute, or a pointer
   * cursor the parent lacks on two or more of them). Only undersized ones are kept, like
   * listener-only targets. A parent that is a control or inside one is passed over: its
   * listener acts on that control.
   */
  const delegatedTargets = (
    known: Set<Element>,
    listened: Set<Element>,
    G: NonNullable<Window['__ca11yTargetPage']>,
  ): Map<Element, { kind: 'action' | 'cursor'; parent: Element }> => {
    const out = new Map<Element, { kind: 'action' | 'cursor'; parent: Element }>();
    const parents = window.__ca11yClickDelegates;
    if (!parents) return out;
    const control = `${INTERACTIVE}, label`;
    for (const p of parents) {
      if (out.size >= MAX_DELEGATED) break;
      if (!p.isConnected || p.ownerDocument !== document) continue;
      if (C.closest(p, control) || !H.isVisible(p) || !isRendered(p)) continue;
      const kids = Array.from(p.children)
        .slice(0, MAX_DELEGATED_KIDS)
        .filter(
          (k) =>
            !known.has(k) &&
            !listened.has(k) &&
            !parents.has(k) &&
            !k.matches(control) &&
            !holdsControl(k) &&
            usableTarget(k),
        );
      const kinds = G.delegatedKinds(
        C.style(p).cursor === 'pointer',
        kids.map((k) => ({
          action: G.hasActionAttribute(k.getAttributeNames()),
          pointer: C.style(k).cursor === 'pointer',
        })),
      );
      kids.forEach((k, i) => {
        const kind = kinds[i];
        if (!kind || out.has(k) || out.size >= MAX_DELEGATED) return;
        const r = k.getBoundingClientRect();
        if (r.width >= 24 && r.height >= 24) return;
        out.set(k, { kind, parent: p });
      });
    }
    return out;
  };

  const targets = (equivalentSelectors: string[]): TargetInfo[] => {
    renderCache.clear();
    // The pure placement and delegation functions (target-page.ts); without them (a probe
    // installed on its own) frames and delegated children are left out, as before #562.
    const G = window.__ca11yTargetPage;
    const labelFor = hiddenControlLabels();
    // Open shadow roots too (#207): a web component's buttons are targets like any other. Then
    // same-origin frames and their open shadow roots (#562), placed in the top page below.
    const known = [
      ...S.elements(document.body, INTERACTIVE).filter(usableTarget),
      ...labelFor.keys(),
      ...(G ? C.frameDocuments() : []).flatMap((doc) =>
        S.elements(doc, INTERACTIVE).filter(usableTarget),
      ),
    ];
    const knownSet = new Set(known);
    const listened = listenerTargets(knownSet);
    const listenerOnly = new Set(listened);
    const delegated = G
      ? delegatedTargets(knownSet, listenerOnly, G)
      : new Map<Element, { kind: 'action' | 'cursor'; parent: Element }>();
    const els = [...known, ...listened, ...delegated.keys()];
    const set = new Set(els);
    const blockOf = (el: Element): Element => {
      for (let n = S.parent(el); n; n = S.parent(n)) {
        if (!C.style(n).display.startsWith('inline')) return n;
      }
      return el.ownerDocument.body;
    };
    /** Text in the surrounding block that is not inside a target: "inline in a sentence". */
    const inSentence = (el: Element): boolean => {
      const block = blockOf(el);
      // The element's own document: it may be in a frame.
      const walker = el.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.textContent ?? '').trim()) continue;
        const p = n.parentElement;
        if (!p || SKIP_TEXT.has(p.tagName)) continue;
        if (el.contains(p) || p.closest(INTERACTIVE)) continue;
        return true;
      }
      return false;
    };
    const small = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width < 24 || r.height < 24;
    };
    const plain = defaultSized(els.filter((el) => small(el) && isPlainText(el)));
    const scroll = { x: window.scrollX, y: window.scrollY };
    const out: TargetInfo[] = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const inFrame = el.ownerDocument !== document;
      // A frame's target is placed in the top page, and only when the frame shows all of it.
      const box =
        inFrame && G
          ? G.frameTargetBox(
              { x: r.x, y: r.y, width: r.width, height: r.height },
              C.frame(el),
              scroll,
            )
          : pageBox(r);
      // `#frame >>> path` in a frame; `host >>> path` inside a shadow root; else plain.
      const selector = inFrame ? C.selector(el) : H.deepSelector(el);
      if (!box || !selector) continue;
      const cs = C.style(el);
      const input = labelFor.get(el);
      let exempt: TargetInfo['exempt'];
      if (cs.display === 'inline' && inSentence(el)) exempt = 'inline';
      else {
        const ua = uaSize(el);
        if (ua && Math.abs(ua.w - r.width) < 0.5 && Math.abs(ua.h - r.height) < 0.5)
          exempt = 'user-agent';
      }
      const ancestors: number[] = [];
      for (let n = S.parent(el); n; n = S.parent(n)) if (set.has(n)) ancestors.push(idOf(n));
      const id = idOf(el);
      const href = hrefOf(el);
      const role = input ? roleOf(input) : roleOf(el);
      const name = (input ? nameOf(input) : nameOf(el)).slice(0, 200);
      const via = delegated.get(el);
      out.push({
        id,
        selector,
        box,
        ancestors,
        ...(exempt ? { exempt } : {}),
        equivalent: [el, ...(input ? [input] : [])].some((x) =>
          equivalentSelectors.some((s) => {
            try {
              return x.matches(s);
            } catch {
              return false;
            }
          }),
        ),
        authorSized: !plain.has(id),
        ...(href ? { href } : {}),
        ...(role ? { role } : {}),
        ...(name ? { name } : {}),
        ...(input ? { control: H.selector(input) } : {}),
        ...(listenerOnly.has(el) ? { listenerOnly: true as const } : {}),
        ...(S.inShadow(el) ? { inShadow: true as const } : {}),
        ...(inFrame ? { inFrame: true as const } : {}),
        ...(via ? { delegated: via.kind, delegatedFrom: H.deepSelector(via.parent) } : {}),
        html: H.snippet(el, 160),
      });
    }
    return out;
  };

  const unreadFrames = (): number => {
    renderCache.clear();
    let n = 0;
    for (const f of C.elements()) {
      if (f.localName !== 'iframe' && f.localName !== 'frame') continue;
      if (!H.isVisible(f) || !isRendered(f)) continue;
      const r = f.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) continue;
      let doc: Document | null = null;
      try {
        doc = (f as HTMLIFrameElement).contentDocument;
      } catch {
        doc = null;
      }
      if (!doc || !doc.body) n++;
    }
    return n;
  };

  const hitSamples = (
    id: number,
    reach: number,
    step: number,
  ): [number, number, number][] | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected || step <= 0) return undefined;
    const parts: Element[] = [el];
    if (el.localName === 'input') parts.push(...Array.from((el as HTMLInputElement).labels ?? []));
    if (el.localName === 'label') {
      const control = (el as HTMLLabelElement).control;
      if (control) parts.push(control);
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    // The element's own viewport: a frame's (#562), where its points are tested.
    const vw = el.ownerDocument.documentElement.clientWidth;
    const vh = el.ownerDocument.documentElement.clientHeight;
    const hitRoot = el.getRootNode() as Document | ShadowRoot;
    const out: [number, number, number][] = [];
    for (let y = r.top - reach + step / 2; y < r.bottom + reach; y += step) {
      if (y < 0 || y >= vh) continue;
      for (let x = r.left - reach + step / 2; x < r.right + reach; x += step) {
        if (x < 0 || x >= vw) continue;
        // The element's own root: a shadow root's hit test returns its content, not the host.
        const hit = hitRoot.elementFromPoint(x, y);
        const on = !!hit && parts.some((p) => p === hit || p.contains(hit));
        out.push([x - r.left, y - r.top, on ? 1 : 0]);
      }
    }
    return out;
  };

  /** The nearest ancestor whose padding box leaves (x, y) out, on an axis it doesn't show overflow. */
  const clipperAt = (el: Element, x: number, y: number): Element | undefined => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const ox = cs.overflowX !== 'visible';
      const oy = cs.overflowY !== 'visible';
      if (!ox && !oy) continue;
      const r = n.getBoundingClientRect();
      const left = r.left + n.clientLeft;
      const top = r.top + n.clientTop;
      if (ox && (x < left || x >= left + n.clientWidth)) return n;
      if (oy && (y < top || y >= top + n.clientHeight)) return n;
    }
    return undefined;
  };
  /**
   * Shows its overflow as a scrollbar (auto, scroll) on the axis that leaves the point out: the
   * horizontal axis when `x` is outside its padding box, else the vertical one.
   */
  const scrollsAt = (n: Element, x: number): boolean => {
    const cs = getComputedStyle(n);
    const r = n.getBoundingClientRect();
    const left = r.left + n.clientLeft;
    const outX = x < left || x >= left + n.clientWidth;
    const v = outX ? cs.overflowX : cs.overflowY;
    return v === 'auto' || v === 'scroll';
  };
  const POPUP =
    'dialog, [popover], [role="dialog"], [role="alertdialog"], [role="menu"], [role="menubar"], ' +
    '[role="listbox"], [role="tooltip"], [role="tree"], [role="grid"]';
  /**
   * The element drawn over a control belongs to a layer that isn't page content: a fixed or
   * sticky bar (it depends on the scroll position), or a pop-up people put away (a box with a
   * pop-up role, or a positioned box with controls of its own, like an open menu).
   */
  const overlayCover = (cover: Element, el: Element): boolean => {
    for (let n: Element | null = cover; n; n = n.parentElement) {
      const p = getComputedStyle(n).position;
      if (p === 'fixed' || p === 'sticky') return true;
      if (n.contains(el)) continue;
      if (n.matches(POPUP)) return true;
      if (p === 'absolute' && (n.matches(INTERACTIVE) || n.querySelector(INTERACTIVE))) return true;
    }
    return false;
  };
  const controlHits = (ids: number[] | null, max: number): ControlHit[] => {
    renderCache.clear();
    const els = ids
      ? ids.map((id) => byId.get(id)).filter((el): el is Element => !!el && el.isConnected)
      : Array.from(document.body.querySelectorAll(INTERACTIVE)).filter(usableTarget).slice(0, max);
    const out: ControlHit[] = [];
    saveScroll();
    try {
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      for (const el of els) {
        const parts: Element[] = [el];
        if (el.localName === 'input')
          parts.push(...Array.from((el as HTMLInputElement).labels ?? []));
        if (el.localName === 'label') {
          const control = (el as HTMLLabelElement).control;
          if (control) parts.push(control);
        }
        const boxes = () =>
          Array.from(el.getClientRects())
            .filter((r) => r.width >= 2 && r.height >= 2)
            .slice(0, 3);
        let rects = boxes();
        const top = Math.min(...rects.map((r) => r.top));
        const bottom = Math.max(...rects.map((r) => r.bottom));
        const left = Math.min(...rects.map((r) => r.left));
        const right = Math.max(...rects.map((r) => r.right));
        if (rects.length && (top < 0 || left < 0 || bottom > vh || right > vw)) {
          window.scrollTo({
            left: window.scrollX + (left + right) / 2 - vw / 2,
            top: window.scrollY + (top + bottom) / 2 - vh / 2,
            behavior: 'instant',
          });
          rects = boxes();
        }
        const outcomes: HitOutcome[] = [];
        let coveredBy: string | undefined;
        let clippedBy: ControlHit['clippedBy'];
        for (const r of rects) {
          const fxs = r.width < 6 ? [0.5] : [0.2, 0.5, 0.8];
          const fys = r.height < 6 ? [0.5] : [0.2, 0.5, 0.8];
          for (const fy of fys) {
            for (const fx of fxs) {
              const x = r.left + r.width * fx;
              const y = r.top + r.height * fy;
              if (x < 0 || y < 0 || x >= vw || y >= vh) {
                outcomes.push('out');
                continue;
              }
              const hit = document.elementFromPoint(x, y);
              if (hit && parts.some((p) => p === hit || p.contains(hit))) {
                outcomes.push('hit');
                continue;
              }
              const clipper = clipperAt(el, x, y);
              if (clipper) {
                if (scrollsAt(clipper, x)) outcomes.push('scrolls');
                else {
                  outcomes.push('clipped');
                  clippedBy ??= {
                    id: idOf(clipper),
                    selector: H.selector(clipper),
                    truncates: getComputedStyle(clipper).textOverflow === 'ellipsis',
                  };
                }
              } else if (!hit) outcomes.push('out');
              else if (overlayCover(hit, el)) outcomes.push('overlay');
              else if (hit.contains(el)) outcomes.push('through');
              else {
                outcomes.push('covered');
                coveredBy ??= H.selector(hit);
              }
            }
          }
        }
        out.push({
          id: idOf(el),
          selector: H.selector(el),
          html: H.snippet(el, 160),
          outcomes,
          ...(coveredBy ? { coveredBy } : {}),
          ...(clippedBy ? { clippedBy } : {}),
        });
      }
    } finally {
      restoreScroll();
    }
    return out;
  };
  const overflowingNow = (ids: number[]): number[] =>
    ids.filter((id) => {
      const el = byId.get(id);
      return (
        !!el &&
        el.isConnected &&
        (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      );
    });

  let circle: HTMLElement | undefined;
  const targetCircle = (box: Box | undefined, diameter: number): void => {
    circle?.remove();
    circle = undefined;
    if (!box) return;
    const c = document.createElement('div');
    const left = box.x + box.width / 2 - diameter / 2;
    const top = box.y + box.height / 2 - diameter / 2;
    c.setAttribute(
      'style',
      `all: initial; position: absolute; left: ${left}px; top: ${top}px; width: ${diameter}px; ` +
        `height: ${diameter}px; box-sizing: border-box; border: 2px solid #d4006a; ` +
        'border-radius: 50%; pointer-events: none; z-index: 2147483647;',
    );
    c.setAttribute('aria-hidden', 'true');
    document.documentElement.appendChild(c);
    circle = c;
  };

  // --- SC 2.5.8: trying the suggested fix (#207 lead 4) ---------------------------------------
  const REPLACED = new Set([
    'img',
    'input',
    'select',
    'textarea',
    'video',
    'canvas',
    'iframe',
    'object',
    'embed',
  ]);
  const targetFixFacts = (id: number): TargetFixFacts | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    const cs = C.style(el);
    const n = (v: string) => parseFloat(v) || 0;
    const replaced = REPLACED.has(el.localName);
    return {
      display: cs.display,
      boxSizing: cs.boxSizing === 'border-box' ? 'border-box' : 'content-box',
      padX: n(cs.paddingLeft) + n(cs.paddingRight) + n(cs.borderLeftWidth) + n(cs.borderRightWidth),
      padY: n(cs.paddingTop) + n(cs.paddingBottom) + n(cs.borderTopWidth) + n(cs.borderBottomWidth),
      replaced,
      movable:
        isHtml(el) &&
        (replaced || cs.display !== 'inline') &&
        (cs.getPropertyValue('translate') || 'none') === 'none',
    };
  };
  /** A target's page box now; a frame's target placed in the top page (#562), null when cut. */
  const targetBoxNow = (e: Element): Box | null => {
    const r = e.getBoundingClientRect();
    const G = window.__ca11yTargetPage;
    if (e.ownerDocument === document || !G) return pageBox(r);
    const local = { x: r.x, y: r.y, width: r.width, height: r.height };
    return G.frameTargetBox(local, C.frame(e), { x: window.scrollX, y: window.scrollY }) ?? null;
  };
  const targetFixTrial = (
    id: number,
    declarations: [string, string][],
    ids: number[],
  ): (Box | null)[] | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected || !isHtml(el)) return undefined;
    const saved = el.getAttribute('style');
    try {
      el.style.setProperty('transition', 'none', 'important');
      for (const [p, v] of declarations) el.style.setProperty(p, v, 'important');
      return ids.map((i) => {
        const e = byId.get(i);
        return e && e.isConnected ? targetBoxNow(e) : null;
      });
    } finally {
      // The old values come back with transitions still off, so no transition starts from the
      // tried values; then the attribute is put back exactly as it was.
      restoreStyleAttr(el, saved);
      el.style.setProperty('transition', 'none', 'important');
      void getComputedStyle(el).getPropertyValue('min-width');
      restoreStyleAttr(el, saved);
    }
  };

  const hasBgImage = (cs: CSSStyleDeclaration) =>
    cs.backgroundImage && cs.backgroundImage !== 'none';
  const alphaOf = (color: string): number => {
    const m = /rgba?\(([^)]+)\)/.exec(color);
    if (!m) {
      if (color === 'transparent') return 0;
      // `oklch(... / 0.5)`, `color(srgb ... / 0)`: modern syntax puts alpha after a slash.
      const slash = /\/\s*([\d.e+-]+)(%?)\s*\)\s*$/i.exec(color);
      return slash ? Number(slash[1]) / (slash[2] ? 100 : 1) : 1;
    }
    const a = (m[1] ?? '').split(/[\s,/]+/).filter(Boolean)[3];
    return a === undefined ? 1 : Number(a.replace('%', '')) / (a.endsWith('%') ? 100 : 1);
  };

  /** Why the text's background is not one solid color, or undefined when it is (axe covers that). */
  const nonSolidReason = (
    el: Element,
    at: { x: number; y: number },
  ): ContrastCandidate['reason'] | undefined => {
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const cs = C.style(n);
      if (hasBgImage(cs)) return 'background-image';
      if (alphaOf(cs.backgroundColor) >= 1) break;
    }
    // The element's own root: a shadow root's hit test returns its content and the page around
    // it; `at` is in the coordinates of the element's own (frame's) viewport.
    const stack = C.root(el).elementsFromPoint(at.x, at.y);
    const start = stack.indexOf(el);
    if (start < 0) return undefined;
    for (const n of stack.slice(start + 1)) {
      const cs = C.style(n);
      if (C.contains(n, el)) {
        if (hasBgImage(cs)) return 'background-image';
        if (alphaOf(cs.backgroundColor) >= 1) return undefined;
        continue;
      }
      if (n.matches(MEDIA) || hasBgImage(cs) || alphaOf(cs.backgroundColor) > 0) return 'overlap';
    }
    return undefined;
  };

  const inViewport = (x: number, y: number, view: Window = window) =>
    x >= 0 && y >= 0 && x < view.innerWidth && y < view.innerHeight;

  /** True when another element (not the text's own element, content or ancestors) covers part of its text. */
  const textObscured = (el: Element, texts: Text[]): boolean => {
    let samples = 0;
    const root = C.root(el);
    const view = C.view(el);
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 1 || r.height < 1) continue;
        for (const fx of [0.1, 0.5, 0.9]) {
          const x = r.left + r.width * fx;
          const y = r.top + r.height / 2;
          if (!inViewport(x, y, view)) continue;
          if (++samples > 30) return false;
          const top = root.elementFromPoint(x, y);
          if (top && top !== el && !C.contains(el, top) && !C.contains(top, el)) return true;
        }
      }
    }
    return false;
  };

  /**
   * True when the element's box is drawn over content that is not one of its ancestors (an
   * absolutely positioned tooltip or popover over the page). axe-core gives up on those ("partially
   * overlaps other elements") even when the element paints its own solid background.
   */
  const drawnOverContent = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const root = C.root(el);
    const view = C.view(el);
    for (const [fx, fy] of [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.5],
      [0.1, 0.9],
      [0.9, 0.9],
    ] as const) {
      const x = r.left + r.width * fx;
      const y = r.top + r.height * fy;
      if (!inViewport(x, y, view)) continue;
      const stack = root.elementsFromPoint(x, y);
      const i = stack.indexOf(el);
      if (i < 0) continue;
      if (stack.slice(i + 1).some((n) => !C.contains(n, el) && !C.contains(el, n))) return true;
    }
    return false;
  };

  /**
   * Mirrors `isSymbolOnlyText` (rules/symbol-contrast.ts), which the page can't import: up to 8
   * code points, no letter or digit in any script, no color emoji.
   */
  const isSymbols = (text: string): boolean => {
    const t = text.trim();
    if (!t || t.length > 16 || Array.from(t).length > 8) return false;
    return !/[\p{L}\p{N}\p{Emoji_Presentation}\uFE0F]/u.test(t);
  };
  const SYMBOL_CONTEXT =
    'a[href], button, [role="button"], [role="link"], td, th, li, label, summary, caption';
  /**
   * True when the symbol is the only visible content of its link, button, cell or list item (or
   * of its parent): text that is visually hidden (`.visually-hidden`) doesn't count, because
   * sighted users only have the symbol.
   */
  const symbolAlone = (el: Element): boolean => {
    const context = C.closest(el, SYMBOL_CONTEXT) ?? C.parent(el) ?? el;
    const walker = el.ownerDocument.createTreeWalker(context, NodeFilter.SHOW_TEXT);
    let shown = '';
    for (let n = walker.nextNode(); n && shown.length <= 64; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || SKIP_TEXT.has(parent.tagName) || !isRendered(parent)) continue;
      shown += n.textContent ?? '';
    }
    return isSymbols(shown);
  };

  /** Controls whose one letter may stand in for their name (`iconLetter`). */
  const ICON_LETTER_CONTROL = 'a[href], button, [role="button"], [role="link"], summary';
  /**
   * Mirrors `isIconLetter` (rules/symbol-contrast.ts), which the page can't import: `text` is all
   * the control around `el` shows, it is one letter (not a digit), and the control's author-given
   * name (`aria-labelledby`, else `aria-label`) is not empty and doesn't hold that letter as a
   * word. A close button that shows "X" and is named "Close" is the common case.
   */
  const iconLetter = (el: Element, text: string): boolean => {
    const t = text.trim();
    if (!t || t.length > 2 || Array.from(t).length !== 1 || !/\p{L}/u.test(t)) return false;
    const control = C.closest(el, ICON_LETTER_CONTROL);
    if (!control || (control.textContent ?? '').trim() !== t) return false;
    let name = '';
    const by = control.getAttribute('aria-labelledby');
    if (by) {
      const root = control.getRootNode() as Document | ShadowRoot;
      name = by
        .split(/\s+/)
        .map((id) => (id ? (root.getElementById(id)?.textContent ?? '') : ''))
        .join(' ');
    }
    if (!name.trim()) name = control.getAttribute('aria-label') ?? '';
    name = name.slice(0, 200).trim().toLocaleLowerCase();
    if (!name) return false;
    return !name.split(/[^\p{L}\p{N}]+/u).includes(t.toLocaleLowerCase());
  };

  /**
   * Mirrors `generatedContentText` (generated-text.ts), which the page can't import: the text a
   * `content` value draws, from its quoted strings and `attr()` values, up to the ` / ` that starts
   * its alternative text. Counters, images and quotes keywords add nothing. Parsed by hand: the
   * value is page CSS (untrusted), so no backtracking pattern runs over it.
   */
  const generatedText = (content: string, attr: (name: string) => string | null): string => {
    let out = '';
    const v = content.slice(0, 2_000);
    let i = 0;
    while (i < v.length) {
      const ch = v[i] as string;
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < v.length && v[j] !== ch) {
          if (v[j] === '\\' && j + 1 < v.length) j++;
          out += v[j];
          j++;
        }
        i = j + 1;
      } else if (ch === '/') {
        break;
      } else if (v.startsWith('attr(', i)) {
        const close = v.indexOf(')', i);
        if (close < 0) break;
        const name = (
          v
            .slice(i + 5, close)
            .trim()
            .split(/\s/)[0] ?? ''
        ).trim();
        if (name) out += attr(name) ?? '';
        i = close + 1;
      } else i++;
    }
    return out;
  };
  /** True when the text has a letter or a digit in any script (not only symbols or spaces). */
  const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
  /** Mirrors `isLargeText` (color.ts). */
  const largeText = (size: number, weight: number) =>
    size >= 24 || (size >= 18.66 && weight >= 700);
  const opacityOf = (el: Element): number => {
    let opacity = 1;
    for (let n: Element | null = el; n; n = C.parent(n)) opacity *= Number(C.style(n).opacity);
    return opacity;
  };
  /**
   * The background behind an element when CSS alone decides it: every translucent background
   * color from the element up to the first opaque one, as a key. Undefined when an image or
   * gradient, a filter, a blend mode or a mask is on the way, or no opaque background is found
   * (the canvas color then depends on the color scheme).
   */
  const solidBackground = (el: Element): string | undefined => {
    const chain: string[] = [];
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const cs = C.style(n);
      if (hasBgImage(cs)) return undefined;
      if (
        (cs.filter && cs.filter !== 'none') ||
        (cs.backdropFilter && cs.backdropFilter !== 'none') ||
        (cs.mixBlendMode && cs.mixBlendMode !== 'normal') ||
        (cs.maskImage && cs.maskImage !== 'none')
      )
        return undefined;
      const a = alphaOf(cs.backgroundColor);
      if (a > 0) chain.push(cs.backgroundColor);
      if (a >= 1) return chain.join('>');
    }
    return undefined;
  };
  /** The element that paints the background behind `el`'s text: an image, or an opaque color. */
  const backgroundOwner = (el: Element): number => {
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const cs = C.style(n);
      if (hasBgImage(cs) || alphaOf(cs.backgroundColor) >= 1) return idOf(n);
    }
    return 0;
  };
  /** True when another element covers one of the viewport points over `el`. */
  const coveredAt = (el: Element, points: { x: number; y: number }[]): boolean => {
    const root = C.root(el);
    const view = C.view(el);
    return points.some(({ x, y }) => {
      if (!inViewport(x, y, view)) return false;
      const top = root.elementFromPoint(x, y);
      return !!top && top !== el && !C.contains(el, top);
    });
  };
  /** The content box of a field, in its own viewport: where its placeholder is drawn. */
  const contentBox = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    const cs = C.style(el);
    const h = el as HTMLElement;
    const left = h.clientLeft + (parseFloat(cs.paddingLeft) || 0);
    const top = h.clientTop + (parseFloat(cs.paddingTop) || 0);
    const right =
      r.width -
      left -
      (parseFloat(cs.paddingRight) || 0) -
      (r.width - h.clientLeft - h.clientWidth);
    const bottom =
      r.height -
      top -
      (parseFloat(cs.paddingBottom) || 0) -
      (r.height - h.clientTop - h.clientHeight);
    return { x: r.x + left, y: r.y + top, width: Math.max(0, right), height: Math.max(0, bottom) };
  };
  /**
   * Where a `::before`/`::after`'s text is drawn, in the element's own viewport: the element's
   * border box for generated content in its flow, or the pseudo-element's own box when it is
   * positioned with the element as its containing block. Undefined for a positioned
   * pseudo-element whose place the computed style doesn't give exactly.
   */
  const generatedBox = (el: Element, which: '::before' | '::after'): Box | undefined => {
    const r = el.getBoundingClientRect();
    const pcs = C.view(el).getComputedStyle(el, which);
    if (pcs.position !== 'absolute' && pcs.position !== 'fixed')
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    const p = pseudoBox(el, which)?.pseudo;
    return p ? { x: r.x + p.x, y: r.y + p.y, width: p.width, height: p.height } : undefined;
  };
  /** A field's placeholder while it is shown, as a candidate. */
  const placeholderCandidate = (el: Element): ContrastCandidate | undefined => {
    if (!el.matches('input, textarea') || !el.matches(':placeholder-shown')) return undefined;
    const text = (el.getAttribute('placeholder') ?? '').trim();
    // A disabled field is an inactive component: SC 1.4.3 exempts its text.
    if (!text || el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true')
      return undefined;
    if (!H.isVisible(el) || !isRendered(el)) return undefined;
    const pcs = C.view(el).getComputedStyle(el, '::placeholder');
    const color = pcs.webkitTextFillColor || pcs.color;
    const opacity = opacityOf(el) * (Number(pcs.opacity) || 0);
    if (alphaOf(color) === 0 || opacity === 0 || pcs.visibility === 'hidden') return undefined;
    const selector = C.selector(el);
    if (!selector) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const box = contentBox(el);
    if (box.width < 2 || box.height < 2) return undefined;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const reason =
      nonSolidReason(el, mid) ??
      (coveredAt(el, [mid, { x: box.x + 4, y: mid.y }]) ? 'obscured' : undefined) ??
      'solid';
    const fontSize = parseFloat(pcs.fontSize);
    const fontWeight = Number(pcs.fontWeight) || 400;
    const shift = C.frame(el);
    const bg = reason === 'solid' && pcs.textShadow === 'none' ? solidBackground(el) : undefined;
    return {
      id: idOf(el),
      selector,
      clip: {
        x: box.x + shift.x + window.scrollX,
        y: box.y + shift.y + window.scrollY,
        width: box.width,
        height: box.height,
      },
      color,
      opacity,
      fontSize,
      fontWeight,
      reason,
      text: text.slice(0, 80),
      part: 'placeholder',
      pair: `${color}|${backgroundOwner(el)}`,
      ...(bg
        ? { sameAs: `placeholder|${color}|${opacity}|${largeText(fontSize, fontWeight)}|${bg}` }
        : {}),
    };
  };
  /** The text of an element's `::before` or `::after`, when it has words, as a candidate. */
  const generatedCandidate = (
    el: Element,
    which: '::before' | '::after',
  ): ContrastCandidate | undefined => {
    const pcs = C.view(el).getComputedStyle(el, which);
    const content = pcs.content;
    if (!content || content === 'none' || content === 'normal') return undefined;
    if (pcs.display === 'none' || pcs.visibility !== 'visible') return undefined;
    const text = generatedText(content, (n) => el.getAttribute(n)).trim();
    // Symbols, punctuation and spaces only (an icon font glyph, a separator): not text.
    if (!text || !hasWords(text)) return undefined;
    const color = pcs.webkitTextFillColor || pcs.color;
    const opacity = opacityOf(el) * (Number(pcs.opacity) || 0);
    if (alphaOf(color) === 0 || opacity === 0 || parseFloat(pcs.fontSize) < 1) return undefined;
    // Gradient generated text has no one color: not measured.
    if (pcs.backgroundClip === 'text' || pcs.webkitBackgroundClip === 'text') return undefined;
    if (!H.isVisible(el) || !isRendered(el)) return undefined;
    const selector = C.selector(el);
    if (!selector) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const box = generatedBox(el, which);
    if (!box || box.width < 2 || box.height < 2) return undefined;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const inFlow = pcs.position !== 'absolute' && pcs.position !== 'fixed';
    const reason =
      nonSolidReason(el, mid) ?? (drawnOverContent(el) ? 'overlap' : undefined) ?? 'solid';
    const fontSize = parseFloat(pcs.fontSize);
    const fontWeight = Number(pcs.fontWeight) || 400;
    const part = which === '::before' ? 'before' : 'after';
    const shift = C.frame(el);
    // The box the glyphs sit on: the pseudo-element's own when it paints one, else (in the flow,
    // with nothing painted by the pseudo-element) the element's.
    const opaqueColor = (cs: CSSStyleDeclaration) =>
      !hasBgImage(cs) && alphaOf(cs.backgroundColor) >= 1 ? cs.backgroundColor : undefined;
    const ownFill =
      opaqueColor(pcs) ??
      (inFlow && !hasBgImage(pcs) && alphaOf(pcs.backgroundColor) === 0
        ? opaqueColor(C.style(el))
        : undefined);
    const bg =
      reason === 'solid' &&
      inFlow &&
      pcs.textShadow === 'none' &&
      !hasBgImage(pcs) &&
      alphaOf(pcs.backgroundColor) === 0
        ? solidBackground(el)
        : undefined;
    return {
      id: idOf(el),
      selector,
      clip: {
        x: box.x + shift.x + window.scrollX,
        y: box.y + shift.y + window.scrollY,
        width: box.width,
        height: box.height,
      },
      color,
      opacity,
      fontSize,
      fontWeight,
      reason,
      text: text.slice(0, 80),
      part,
      pair: `${color}|${backgroundOwner(el)}`,
      ...(ownFill ? { ownFill } : {}),
      ...(bg
        ? { sameAs: `${part}|${color}|${opacity}|${largeText(fontSize, fontWeight)}|${bg}` }
        : {}),
    };
  };

  const contrastCandidates = (limit: number): ContrastCandidates => {
    // `0` switches the check off (the run is then narrowed, not capped).
    if (limit <= 0) return { candidates: [], truncated: false, unmeasured: 0 };
    renderCache.clear();
    const text: ContrastCandidate[] = [];
    const extra: ContrastCandidate[] = [];
    const symbols: ContrastCandidate[] = [];
    let truncated = false;
    let unmeasured = 0;
    /** Adds a candidate; false once the list is full (the cap then left one out). */
    const add = (list: ContrastCandidate[], c: ContrastCandidate | undefined): boolean => {
      if (!c) return true;
      if (list.length < limit) {
        list.push(c);
        return true;
      }
      truncated = true;
      return false;
    };
    let extraFull = false;
    const sx = window.scrollX;
    const sy = window.scrollY;
    // Text in open shadow roots and same-origin frames too (#188): C.elements() walks into them.
    for (const el of C.elements()) {
      if (SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      // Text no rules scanner measures, on any background (#188).
      if (!extraFull) {
        extraFull =
          !add(extra, placeholderCandidate(el)) ||
          !add(extra, generatedCandidate(el, '::before')) ||
          !add(extra, generatedCandidate(el, '::after'));
      }
      const texts = ownText(el);
      if (!texts.length || !H.isVisible(el) || !isRendered(el)) continue;
      const cs = C.style(el);
      if (alphaOf(cs.color) === 0 && alphaOf(cs.webkitTextFillColor) === 0 && !hasBgImage(cs))
        continue;
      const clipped = cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text';
      const transparentFill = alphaOf(cs.webkitTextFillColor || cs.color) === 0;
      // Gradient text: the glyphs show the element's background, clipped to the text, through a
      // transparent fill. Measured from that background (#188). Outlined text (a transparent fill
      // without it) and a fill painted over a clipped background have no measurable color: the
      // page view is marked incomplete instead of passing silently.
      const gradient = clipped && transparentFill;
      if (!gradient && (clipped || transparentFill)) {
        if (alphaOf(cs.color) > 0 || clipped) unmeasured++;
        continue;
      }
      if (gradient && !(hasBgImage(cs) || alphaOf(cs.backgroundColor) > 0)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      // Ranges and rects of text in a frame are in the frame's viewport: shift them to the top's.
      const shift = C.frame(el);
      let union: Box | undefined;
      for (const t of texts) {
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(t);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width < 1 || r.height < 1) continue;
          const b = pageBox(r);
          b.x += shift.x;
          b.y += shift.y;
          union = union
            ? {
                x: Math.min(union.x, b.x),
                y: Math.min(union.y, b.y),
                width: Math.max(union.x + union.width, b.x + b.width) - Math.min(union.x, b.x),
                height: Math.max(union.y + union.height, b.y + b.height) - Math.min(union.y, b.y),
              }
            : b;
        }
      }
      if (!union) continue;
      const first = el.ownerDocument.createRange();
      first.selectNodeContents(texts[0] as Text);
      const fr = first.getClientRects()[0];
      if (!fr) continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const fr2 = first.getClientRects()[0] ?? fr;
      const fontSize = parseFloat(cs.fontSize);
      const fontWeight = Number(cs.fontWeight) || 400;
      if (gradient) {
        // The element's own background is the fill: what is behind starts at its parent.
        const parent = C.parent(el);
        add(extra, {
          id: idOf(el),
          selector,
          clip: union,
          color: '',
          fill:
            cs.backgroundImage !== 'none' ? cs.backgroundImage.slice(0, 200) : cs.backgroundColor,
          opacity: opacityOf(el),
          fontSize,
          fontWeight,
          reason:
            (parent &&
              nonSolidReason(parent, { x: fr2.x + fr2.width / 2, y: fr2.y + fr2.height / 2 })) ??
            'solid',
          text: (el.textContent ?? '').trim().slice(0, 80),
          part: 'gradient',
          pair: `${cs.backgroundImage}|${parent ? backgroundOwner(parent) : 0}`,
        });
        continue;
      }
      // axe-core leaves text that is only symbols open on any background (#188), and one letter
      // too: a close button's "X" named "Close" is an icon, so 1.4.11's 3:1 applies (ACT afw4f7).
      const ownString = texts.map((t) => t.textContent ?? '').join('');
      const letterIcon = !isSymbols(ownString) && iconLetter(el, ownString);
      const symbolOnly = letterIcon || isSymbols(ownString);
      const reason =
        nonSolidReason(el, { x: fr2.x + fr2.width / 2, y: fr2.y + fr2.height / 2 }) ??
        (textObscured(el, texts) ? 'obscured' : drawnOverContent(el) ? 'overlap' : undefined) ??
        (symbolOnly ? 'solid' : undefined);
      if (!reason) continue;
      const color = cs.webkitTextFillColor || cs.color;
      const opacity = opacityOf(el);
      const candidate: ContrastCandidate = {
        id: idOf(el),
        selector,
        clip: union,
        color,
        opacity,
        fontSize,
        fontWeight,
        reason,
        text: (el.textContent ?? '').trim().slice(0, 80),
        pair: `${color}|${backgroundOwner(el)}`,
      };
      if (symbolOnly) {
        // The letter is all its control shows (`iconLetter` checks that).
        const alone = letterIcon || symbolAlone(el);
        candidate.symbols = letterIcon ? { alone, iconLetter: true } : { alone };
        const bg = reason === 'solid' && cs.textShadow === 'none' ? solidBackground(el) : undefined;
        if (bg) candidate.sameAs = `symbols|${alone}|${color}|${opacity}|${bg}`;
        add(symbols, candidate);
      } else add(text, candidate);
    }
    window.scrollTo(sx, sy);
    return { candidates: [...text, ...extra, ...symbols], truncated, unmeasured };
  };

  // --- SC 1.4.3 in hover and focus states (#188 item 3) ------------------------------------------
  const STATE_LINKS = 'a[href], [role="link"]';
  const STATE_CONTROLS =
    'a[href], button, summary, [role="link"], [role="button"], [role="tab"], [role="menuitem"], ' +
    '[role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="switch"]';
  /** The elements holding a control's visible words (the control or ones inside it), at most 3. */
  const stateTexts = (control: Element): Element[] => {
    const out: Element[] = [];
    for (const el of [control, ...Array.from(control.querySelectorAll('*'))]) {
      if (out.length >= 3) break;
      if (SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      const texts = ownText(el);
      if (!texts.length || !hasWords(texts.map((t) => t.textContent ?? '').join(''))) continue;
      if (!H.isVisible(el) || !isRendered(el)) continue;
      const cs = C.style(el);
      // Gradient and outlined text have no one color: the default-state pass measures those.
      if (cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text') continue;
      if (alphaOf(cs.webkitTextFillColor || cs.color) === 0) continue;
      out.push(el);
    }
    return out;
  };
  /**
   * Everything that decides a text element's contrast now: its color, opacity, shadow, size and
   * weight, and each background, filter and blend mode behind it up to the first opaque color.
   */
  const stateLook = (el: Element): string => {
    const cs = C.style(el);
    const parts = [
      cs.webkitTextFillColor || cs.color,
      String(opacityOf(el)),
      cs.textShadow,
      cs.fontSize,
      cs.fontWeight,
    ];
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const s = C.style(n);
      const alpha = alphaOf(s.backgroundColor);
      // A wrapper that paints nothing (a transparent background with no image, filter or blend
      // mode) doesn't change the text's contrast: leaving it out lets links styled alike in
      // lists of different depths share a style group.
      if (alpha === 0 && !hasBgImage(s) && s.filter === 'none' && s.mixBlendMode === 'normal')
        continue;
      parts.push(
        `${s.backgroundColor}/${s.backgroundImage.slice(0, 160)}/${s.filter}/${s.mixBlendMode}`,
      );
      if (alpha >= 1) break;
    }
    return parts.join('|');
  };
  const STATE_POINTS = [
    [0.1, 0.1],
    [0.9, 0.1],
    [0.5, 0.5],
    [0.1, 0.9],
    [0.9, 0.9],
  ] as const;
  /**
   * Nothing but the element, what is inside it and its ancestors is hit at five points of its
   * box, down to the first ancestor with an opaque background. False when a point is off screen
   * or misses the element: the check can't tell.
   */
  const drawnAlone = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const root = C.root(el);
    const view = C.view(el);
    for (const [fx, fy] of STATE_POINTS) {
      const x = r.left + r.width * fx;
      const y = r.top + r.height * fy;
      if (!inViewport(x, y, view)) return false;
      const stack = root.elementsFromPoint(x, y);
      const i = stack.indexOf(el);
      if (i < 0) return false;
      if (stack.slice(0, i).some((n) => !C.contains(el, n))) return false;
      for (const n of stack.slice(i + 1)) {
        if (!C.contains(n, el)) return false;
        if (alphaOf(C.style(n).backgroundColor) >= 1) break;
      }
    }
    return true;
  };
  /** `StateTextStyle.texts[].solid` for one text element. */
  const stateSolid = (el: Element): string | undefined => {
    if (C.style(el).textShadow !== 'none') return undefined;
    const bg = solidBackground(el);
    return bg && drawnAlone(el) ? bg : undefined;
  };
  /** The control, one of its text elements or an ancestor has its own hover or focus listener. */
  const listenedFor = (control: Element, texts: Element[]): boolean => {
    const marked = window.__ca11yHoverListened;
    if (!marked?.size) return false;
    if (texts.some((t) => marked.has(t))) return true;
    for (let n: Element | null = control; n && n !== document.body; n = n.parentElement)
      if (marked.has(n)) return true;
    return false;
  };
  const stateChain = (
    id: number,
    textIds: number[],
  ): [Element[], Element[], Element[]] | undefined => {
    const control = byId.get(id);
    if (!control || !control.isConnected) return undefined;
    const above: Element[] = [];
    for (let n = control.parentElement; n; n = n.parentElement) above.push(n);
    const inside = new Set<Element>();
    for (const t of textIds) {
      const tel = byId.get(t);
      if (!tel || tel === control || !control.contains(tel)) continue;
      // The text element and the elements between it and the control are hovered with it.
      for (let n: Element | null = tel; n && n !== control; n = n.parentElement) inside.add(n);
    }
    return [[control], above, [...inside]];
  };
  const stateTextCandidates = (
    max: number,
  ): { candidates: StateTextCandidate[]; truncated: boolean } => {
    if (max <= 0) return { candidates: [], truncated: false };
    renderCache.clear();
    const candidates: StateTextCandidate[] = [];
    for (const el of Array.from(document.body.querySelectorAll(STATE_CONTROLS))) {
      // A control inside another one (a link in a button) is hovered and focused with it.
      if (el.parentElement?.closest(STATE_CONTROLS)) continue;
      if (el.closest('svg')) continue;
      // Disabled controls are inactive components: SC 1.4.3 exempts their text.
      if (el.matches(':disabled') || el.closest('[aria-disabled="true"]')) continue;
      if (!H.isVisible(el) || !isRendered(el)) continue;
      const texts = stateTexts(el);
      if (!texts.length) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      if (candidates.length >= max) return { candidates, truncated: true };
      const listened = listenedFor(el, texts);
      const kind = el.matches(STATE_LINKS)
        ? 'link'
        : el.matches('button, [role="button"]')
          ? 'button'
          : 'control';
      candidates.push({
        id: idOf(el),
        selector,
        name: normText(el.textContent).slice(0, 80),
        kind,
        texts: texts.map(idOf),
        styleKey: `${classKey(el)}[${el.getAttribute('role') ?? ''}]|${texts.map(stateLook).join('||')}`,
        listened,
      });
    }
    return { candidates, truncated: false };
  };
  const stateTextStyle = (
    id: number,
    textIds: number[],
    solid = false,
  ): StateTextStyle | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    const active = H.deepActive();
    let focusVisible = false;
    try {
      focusVisible = active === el && el.matches(':focus-visible');
    } catch {
      // A browser without :focus-visible: focus can't be told from a click's.
    }
    const texts: StateTextStyle['texts'] = [];
    for (const t of textIds) {
      const tel = byId.get(t);
      if (!tel || !tel.isConnected) return undefined;
      const cs = C.style(tel);
      const bg = solid ? stateSolid(tel) : undefined;
      texts.push({
        look: stateLook(tel),
        color: cs.webkitTextFillColor || cs.color,
        opacity: opacityOf(tel),
        fontSize: parseFloat(cs.fontSize),
        fontWeight: Number(cs.fontWeight) || 400,
        ...(bg ? { solid: bg } : {}),
      });
    }
    return { hovered: el.matches(':hover'), focusVisible, texts };
  };
  const TRANSITIONS_OFF_ID = 'ca11y-visual-transitions-off';
  const setTransitionsOff = (off: boolean) => {
    const existing = document.getElementById(TRANSITIONS_OFF_ID);
    if (!off) {
      existing?.remove();
      return;
    }
    if (existing) return;
    const s = document.createElement('style');
    s.id = TRANSITIONS_OFF_ID;
    s.textContent =
      '*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important}';
    (document.head ?? document.documentElement).appendChild(s);
  };

  // --- SC 1.4.11: non-text contrast candidates (#194) --------------------------------------------
  const TEXT_FIELDS =
    'input:not([type]), input[type="text"], input[type="email"], input[type="password"], input[type="search"], ' +
    'input[type="tel"], input[type="url"], input[type="number"], input[type="date"], select, textarea';
  const NON_TEXT_SELECTOR =
    `${TEXT_FIELDS}, button, [role="button"], input[type="checkbox"], input[type="radio"], ` +
    'input[type="range"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"]';
  type ToggleControl = NonNullable<NonTextCandidate['control']>;
  /** A box drawn for a control: an element, or an element's `::before`/`::after` (`pseudo`). */
  interface DrawnBox {
    el: Element;
    cs: CSSStyleDeclaration;
    pseudo?: Box;
  }
  const BOX_SIDES = ['top', 'right', 'bottom', 'left'] as const;
  const sideValue = (cs: CSSStyleDeclaration, side: string, part: string) =>
    cs.getPropertyValue(`border-${side}-${part}`);
  const sideWidth = (cs: CSSStyleDeclaration, side: string) => {
    const style = sideValue(cs, side, 'style');
    return style === 'none' || style === 'hidden'
      ? 0
      : parseFloat(sideValue(cs, side, 'width')) || 0;
  };
  /** Paints something of its own: a visible border, a fill, a background image or a shadow. */
  const paints = (cs: CSSStyleDeclaration): boolean =>
    BOX_SIDES.some((s) => sideWidth(cs, s) >= 1 && alphaOf(sideValue(cs, s, 'color')) > 0) ||
    alphaOf(cs.backgroundColor) > 0 ||
    !!hasBgImage(cs) ||
    cs.boxShadow !== 'none';
  /**
   * Paints outside its border box at rest: an outer box shadow (a "ring") or an outline. The
   * boundary samples sit inside the box and 2px outside it, so such a ring could be missed.
   */
  const drawsOutside = (cs: CSSStyleDeclaration): boolean => {
    if (cs.outlineStyle !== 'none' && (parseFloat(cs.outlineWidth) || 0) >= 1) return true;
    if (cs.boxShadow === 'none') return false;
    // One entry per shadow: split on commas outside parentheses (colors have commas too).
    let depth = 0;
    let start = 0;
    const shadows: string[] = [];
    for (let i = 0; i < cs.boxShadow.length; i++) {
      const ch = cs.boxShadow[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        shadows.push(cs.boxShadow.slice(start, i));
        start = i + 1;
      }
    }
    shadows.push(cs.boxShadow.slice(start));
    return shadows.some((sh) => !sh.includes('inset'));
  };
  /**
   * True when focus is in the control or its drawn box: a ring seen now may be its focus style,
   * which is gone when the box is measured (blurred first), so it doesn't count as a resting ring.
   */
  const focusedIn = (...els: Element[]): boolean => {
    let active: Element | null = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return !!active && els.some((e) => e === active || e.contains(active));
  };
  const borderless = (cs: CSSStyleDeclaration): boolean =>
    BOX_SIDES.every((s) => sideWidth(cs, s) < 1 || alphaOf(sideValue(cs, s, 'color')) === 0);
  /** The size a checkbox or radio box, or a switch track, is drawn at. Anything else is not one. */
  const toggleSized = (w: number, h: number, control: ToggleControl): boolean =>
    control === 'switch'
      ? h >= 8 && h <= 48 && w >= h && w <= 120
      : w >= 8 && h >= 8 && w <= 48 && h <= 48;
  /**
   * Largest corner radii (horizontal, vertical) in px, scaled down as CSS does when they don't fit
   * the box. A computed percentage is of the box's width (horizontal) or height (vertical).
   */
  const radiusOf = (cs: CSSStyleDeclaration, w: number, h: number): { x: number; y: number } => {
    const px = (v: string, side: number) =>
      (v.endsWith('%') ? (parseFloat(v) / 100) * side : parseFloat(v)) || 0;
    let rx = 0;
    let ry = 0;
    for (const corner of ['top-left', 'top-right', 'bottom-right', 'bottom-left']) {
      const [a = '0', b = a] = cs.getPropertyValue(`border-${corner}-radius`).trim().split(' ');
      rx = Math.max(rx, px(a, w));
      ry = Math.max(ry, px(b, h));
    }
    const f = Math.min(1, rx ? w / (2 * rx) : 1, ry ? h / (2 * ry) : 1);
    return { x: rx * f, y: ry * f };
  };
  /**
   * Understanding 1.4.11 exempts a control the author didn't restyle: its border and fill are the
   * browser's. Compares the computed look with a fresh copy of the same control in a shadow root
   * under `all: initial` (no page style reaches it), in the same color scheme.
   */
  const uaLookCache = new Map<string, string>();
  const lookOf = (cs: CSSStyleDeclaration): string =>
    [
      cs.getPropertyValue('appearance'),
      cs.backgroundColor,
      cs.backgroundImage,
      ...BOX_SIDES.flatMap((s) => [
        sideValue(cs, s, 'style'),
        sideValue(cs, s, 'width'),
        sideValue(cs, s, 'color'),
      ]),
    ].join('|');
  const userAgentLook = (el: Element, cs: CSSStyleDeclaration): boolean => {
    const type = el.localName === 'input' ? (el as HTMLInputElement).type : '';
    const select = el as HTMLSelectElement;
    const multi = el.localName === 'select' && (select.multiple || select.size > 1);
    const scheme = cs.getPropertyValue('color-scheme');
    const key = `${el.localName}:${type}:${multi}:${scheme}`;
    let look = uaLookCache.get(key);
    if (look === undefined) {
      const host = document.createElement('div');
      host.setAttribute('style', 'all: initial; position: absolute; left: -9999px; top: 0;');
      host.style.setProperty('color-scheme', scheme);
      const root = host.attachShadow({ mode: 'open' });
      const copy = document.createElement(el.localName);
      if (type) copy.setAttribute('type', type);
      if (multi) copy.setAttribute('multiple', '');
      root.appendChild(copy);
      document.documentElement.appendChild(host);
      look = lookOf(getComputedStyle(copy));
      host.remove();
      uaLookCache.set(key, look);
    }
    return look === lookOf(cs);
  };
  /**
   * The border box of an absolutely positioned `::before`/`::after` (the usual way a label draws a
   * custom checkbox), relative to its element's border box. Only boxes whose place the computed
   * style gives exactly: the element is their containing block, and any transform is a translation.
   */
  const pseudoBox = (host: Element, which: '::before' | '::after'): DrawnBox | undefined => {
    const cs = getComputedStyle(host, which);
    if (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none') return undefined;
    const hostCs = getComputedStyle(host);
    if (cs.position !== 'absolute' || hostCs.position === 'static') return undefined;
    if (hostCs.display.startsWith('inline') && hostCs.display !== 'inline-block') return undefined;
    const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : Number.NaN);
    let width = px(cs.width);
    let height = px(cs.height);
    const left = px(cs.left);
    const top = px(cs.top);
    if (![width, height, left, top].every(Number.isFinite)) return undefined;
    if (cs.boxSizing !== 'border-box') {
      width +=
        (parseFloat(cs.paddingLeft) || 0) +
        (parseFloat(cs.paddingRight) || 0) +
        sideWidth(cs, 'left') +
        sideWidth(cs, 'right');
      height +=
        (parseFloat(cs.paddingTop) || 0) +
        (parseFloat(cs.paddingBottom) || 0) +
        sideWidth(cs, 'top') +
        sideWidth(cs, 'bottom');
    }
    let tx = 0;
    let ty = 0;
    if (cs.transform !== 'none') {
      const m = cs.transform.startsWith('matrix(')
        ? cs.transform.slice(7, -1).split(',').map(Number)
        : [];
      if (m.length !== 6 || m[0] !== 1 || m[1] !== 0 || m[2] !== 0 || m[3] !== 1) return undefined;
      tx = m[4] ?? 0;
      ty = m[5] ?? 0;
    }
    const h = host as HTMLElement;
    return {
      el: host,
      cs,
      pseudo: {
        x: h.clientLeft + left + (parseFloat(cs.marginLeft) || 0) + tx,
        y: h.clientTop + top + (parseFloat(cs.marginTop) || 0) + ty,
        width,
        height,
      },
    };
  };
  /** An element drawn as a checkbox or radio box, or a switch track: no text, the right size, paints. */
  const drawnElement = (el: Element, control: ToggleControl): DrawnBox | undefined => {
    if (el.matches('input, select, textarea, button, img, svg, video, canvas, iframe, object'))
      return undefined;
    if ((el.textContent ?? '').trim() || !H.isVisible(el) || !isRendered(el)) return undefined;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return toggleSized(r.width, r.height, control) && paints(cs) ? { el, cs } : undefined;
  };
  const drawnPseudo = (host: Element, control: ToggleControl): DrawnBox | undefined => {
    if (!H.isVisible(host) || !isRendered(host)) return undefined;
    for (const which of ['::before', '::after'] as const) {
      const p = pseudoBox(host, which);
      if (p?.pseudo && toggleSized(p.pseudo.width, p.pseudo.height, control) && paints(p.cs))
        return p;
    }
    return undefined;
  };
  /**
   * The box drawn inside `host` for its control: an element with no text (a switch button's
   * track, the span a label draws as the box), else the host's own `::before`/`::after`.
   */
  const drawnInside = (host: Element, control: ToggleControl, skip?: Element) => {
    for (const child of Array.from(host.querySelectorAll('*'))) {
      if (skip && (child === skip || child.contains(skip))) continue;
      const d = drawnElement(child, control);
      if (d) return d;
    }
    return drawnPseudo(host, control);
  };
  /**
   * The box people see for a checkbox or radio button they can't see (visually hidden, or
   * transparent over its box): the styled element right after it, or what its label draws.
   */
  const drawnFor = (input: HTMLInputElement, control: ToggleControl): DrawnBox | undefined => {
    const next = input.nextElementSibling;
    if (next && next.localName !== 'label') {
      const d = drawnElement(next, control) ?? drawnPseudo(next, control);
      if (d) return d;
    }
    for (const label of Array.from(input.labels ?? [])) {
      const d = drawnInside(label, control, input);
      if (d) return d;
    }
    return undefined;
  };
  const toggleControlOf = (el: Element): ToggleControl | undefined => {
    const role = (el.getAttribute('role') ?? '').trim();
    if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'slider')
      return role;
    if (el.localName !== 'input' || role) return undefined;
    const type = (el as HTMLInputElement).type;
    return type === 'checkbox' || type === 'radio' ? type : type === 'range' ? 'slider' : undefined;
  };
  const boxOf = (cs: CSSStyleDeclaration) => ({
    borders: {
      top: sideWidth(cs, 'top'),
      right: sideWidth(cs, 'right'),
      bottom: sideWidth(cs, 'bottom'),
      left: sideWidth(cs, 'left'),
    },
    borderColors: {
      top: cs.borderTopColor,
      right: cs.borderRightColor,
      bottom: cs.borderBottomColor,
      left: cs.borderLeftColor,
    },
    shadow: cs.boxShadow !== 'none',
  });
  const selectorOf = (el: Element) => C.selector(el) ?? H.selector(el);
  /** A visible `<label>` right above a field (at most 16px between), relative to the field. */
  const labelAbove = (el: Element, r: DOMRect): Box | undefined => {
    for (const l of Array.from((el as HTMLInputElement).labels ?? [])) {
      if (!H.isVisible(l) || !isRendered(l)) continue;
      const lr = l.getBoundingClientRect();
      const gap = r.top - lr.bottom;
      if (gap < -1 || gap > 16 || lr.right <= r.left || lr.left >= r.right) continue;
      return { x: lr.x - r.x, y: lr.y - r.y, width: lr.width, height: lr.height };
    }
    return undefined;
  };
  /** Text fields and icon-only buttons, as before #194, minus the browser's own controls. */
  const fieldCandidate = (el: Element): NonTextCandidate | undefined => {
    if (!H.isVisible(el) || !isRendered(el)) return undefined;
    let kind: NonTextCandidate['kind'];
    if (el.matches(TEXT_FIELDS)) kind = 'input';
    else {
      const label = ((el as HTMLElement).innerText ?? '').trim();
      if (label) return undefined;
      if (!el.querySelector('svg, img') && !hasBgImage(getComputedStyle(el))) return undefined;
      kind = 'icon-button';
    }
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return undefined;
    if (el.matches('input, select, textarea, button') && userAgentLook(el, cs)) return undefined;
    const label = kind === 'input' && borderless(cs) ? labelAbove(el, r) : undefined;
    return {
      id: idOf(el),
      selector: selectorOf(el),
      box: pageBox(r),
      ...boxOf(cs),
      ...(cs.boxShadow !== 'none' && !focusedIn(el) ? { boxShadow: cs.boxShadow } : {}),
      kind,
      radius: radiusOf(cs, r.width, r.height),
      ...(label ? { label } : {}),
    };
  };
  /** A checkbox, radio button, switch or slider the author drew (#194 item 1). */
  const toggleCandidate = (el: Element, control: ToggleControl): NonTextCandidate | undefined => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const native = el.localName === 'input';
    const seen = H.isVisible(el) && isRendered(el) && r.width >= 4 && r.height >= 4;
    let drawn: DrawnBox | undefined;
    if (native && seen) {
      // Drawn by the browser (accent-color included): exempt, like any unstyled control.
      if (cs.getPropertyValue('appearance') !== 'none') return undefined;
      drawn = { el, cs };
    } else if (native) {
      if (control !== 'slider') drawn = drawnFor(el as HTMLInputElement, control);
    } else if (seen) {
      const own = ((el as HTMLElement).innerText ?? '').trim();
      const fits = control === 'slider' ? r.height <= 64 : toggleSized(r.width, r.height, control);
      if (!own && fits && paints(cs)) drawn = { el, cs };
      else if (control !== 'slider') drawn = drawnInside(el, control);
    }
    if (!drawn) return undefined;
    const hr = drawn.el.getBoundingClientRect();
    const p = drawn.pseudo;
    const rect = p
      ? new DOMRect(hr.x + p.x, hr.y + p.y, p.width, p.height)
      : new DOMRect(hr.x, hr.y, hr.width, hr.height);
    if (rect.width < 4 || rect.height < 4) return undefined;
    const how: NonTextCandidate['drawn'] = p ? 'pseudo' : drawn.el !== el ? 'sibling' : undefined;
    const checked = native
      ? (el as HTMLInputElement).checked
      : el.getAttribute('aria-checked') === 'true';
    return {
      id: idOf(drawn.el),
      selector: selectorOf(drawn.el),
      box: pageBox(rect),
      ...boxOf(drawn.cs),
      kind: control === 'slider' ? 'slider' : 'toggle',
      control,
      radius: radiusOf(drawn.cs, rect.width, rect.height),
      background: drawn.cs.backgroundColor,
      ...(how ? { drawn: how } : {}),
      ...(drawn.el !== el ? { controlId: idOf(el) } : {}),
      ...(native ? { native: true } : {}),
      ...(!focusedIn(el, drawn.el) && drawsOutside(drawn.cs) ? { outside: true } : {}),
      checked,
      ...(p ? { pseudo: p } : {}),
    };
  };
  const nonTextCandidates = (max: number): NonTextCandidate[] => {
    renderCache.clear();
    const out: NonTextCandidate[] = [];
    const taken = new Set<string>();
    // The composed tree, so fields inside open shadow roots (design-system components) are
    // measured too. Frames are not: their pixels sit at an offset this check doesn't apply.
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !el.matches(NON_TEXT_SELECTOR)) continue;
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
        continue;
      if (C.closest(el, '[aria-hidden="true"], [inert]')) continue;
      const control = toggleControlOf(el);
      const c = control ? toggleCandidate(el, control) : fieldCandidate(el);
      if (!c) continue;
      // One box once: a label's box is not measured again for a second control.
      const key = `${c.id}:${c.pseudo ? `${c.pseudo.x},${c.pseudo.y}` : ''}`;
      if (taken.has(key)) continue;
      taken.add(key);
      out.push(c);
    }
    return out;
  };

  // --- SC 1.4.11: informative graphics (#194 item 4) --------------------------------------------
  /** The same test as `looksLikeLogo` (graphics.ts), which the probe can't import. */
  const logoHint = (hints: (string | null | undefined)[]): boolean =>
    hints.some((h) => {
      const t = (h ?? '').slice(0, 300).toLowerCase();
      return (
        t.includes('logo') ||
        t.includes('brand') ||
        t.includes('wordmark') ||
        t.includes('trademark')
      );
    });
  /** The same test as `isSvgIconImage` (graphics.ts), which the probe can't import. */
  const svgIconImage = (src: string, w: number, h: number): boolean => {
    if (w > 64 || h > 64) return false;
    const v = src.slice(0, 2048).trim().toLowerCase();
    if (v.startsWith('data:')) return v.startsWith('data:image/svg+xml');
    const path = v.split('#')[0]?.split('?')[0] ?? '';
    return path.endsWith('.svg');
  };
  /** A graphic's accessible name: aria-label, aria-labelledby, alt, an SVG `<title>`, title. */
  const graphicName = (el: Element): string => {
    const aria = squash(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const root = C.root(el);
      const text = squash(
        by
          .split(' ')
          .filter(Boolean)
          .map((ref) => root.getElementById(ref)?.textContent ?? '')
          .join(' '),
      );
      if (text) return text;
    }
    if (el.localName === 'img') return squash(el.getAttribute('alt'));
    if (el.localName === 'svg') {
      const title = Array.from(el.children).find((c) => c.localName === 'title');
      const text = squash(title?.textContent);
      if (text) return text;
    }
    return squash(el.getAttribute('title'));
  };
  const GRAPHIC_SELECTOR = 'svg, img, canvas, [role="img"]';
  const GRAPHIC_ROLES = new Set(['img', 'graphics-document', 'graphics-symbol']);
  /** The same test as `namedAsChart` (graphic-parts.ts), which the probe can't import. */
  const CHART_WORDS = new Set(['chart', 'charts', 'graph', 'graphs']);
  const namedAsChart = (name: string): boolean => {
    let word = '';
    for (const ch of `${name.slice(0, 300).toLowerCase()} `) {
      if (ch >= 'a' && ch <= 'z') word += ch;
      else {
        if (CHART_WORDS.has(word)) return true;
        word = '';
      }
    }
    return false;
  };
  /**
   * The link an SVG or `<img>` is the only content of (#562): a link (`a[href]` or `role="link"`)
   * that shows no text, so the icon is all people see of it. Its own `aria-hidden` or role doesn't
   * matter: hiding an icon from screen readers doesn't hide it from the eye.
   */
  const iconLinkOf = (el: Element): Element | undefined => {
    if (el.localName !== 'svg' && el.localName !== 'img') return undefined;
    const up = C.parent(el);
    const control = up ? C.closest(up, `${INTERACTIVE}, label`) : null;
    if (!control || !control.matches('a[href], [role="link"]')) return undefined;
    return squash((control as HTMLElement).innerText) ? undefined : control;
  };
  const graphicCandidate = (el: Element): GraphicCandidate | undefined => {
    const role = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '';
    const local = el.localName;
    const link = iconLinkOf(el);
    if (
      !link &&
      (role ? !GRAPHIC_ROLES.has(role) : local !== 'svg' && local !== 'img' && local !== 'canvas')
    )
      return undefined;
    // The outer graphic is measured whole: an SVG in a chart container or in another SVG is a part.
    const up = C.parent(el);
    if (up && C.closest(up, GRAPHIC_SELECTOR)) return undefined;
    if (C.closest(link ?? el, '[aria-hidden="true"], [inert]')) return undefined;
    if (!link && C.closest(el, `${INTERACTIVE}, label`)) return undefined;
    if (!H.isVisible(el) || !isRendered(el)) return undefined;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return undefined;
    const name = (link && graphicName(link)) || graphicName(el);
    if (!name) return undefined;
    const src =
      local === 'img' ? (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src : '';
    const hints = [name, src, el.id, el.getAttribute('class')];
    if (link) hints.push(link.id, link.getAttribute('class'));
    if (logoHint(hints)) return undefined;
    const chart = namedAsChart(name);
    let kind: GraphicCandidate['kind'];
    let parts: GraphicCandidate['parts'];
    if (link) {
      if (local === 'img' && !svgIconImage(src, r.width, r.height)) return undefined;
      kind = 'link-icon';
    } else if (local === 'svg') {
      kind = 'svg';
      if (r.width > 64 || r.height > 64) parts = 'svg';
    } else if (local === 'img') {
      // An SVG icon, or a raster chart read colour by colour; other raster images may be photos.
      if (svgIconImage(src, r.width, r.height)) kind = 'img';
      else if (chart) {
        kind = 'img';
        parts = 'raster';
      } else return undefined;
    } else if (local === 'canvas') {
      // A canvas with no graphic role counts only when its name says it is a chart.
      if (!role && !chart) return undefined;
      kind = 'canvas';
      if (chart) parts = 'raster';
    } else {
      // Text of its own is measured as text; raster content may be a photo or a screenshot. An
      // element drawn only by its own background (no child elements) is usually a CSS photo, and
      // so is a background image.
      if (squash((el as HTMLElement).innerText)) return undefined;
      if (!el.firstElementChild) return undefined;
      if (el.querySelector('img, picture, video, iframe, object, embed')) return undefined;
      const urlBg = (e: Element) => getComputedStyle(e).backgroundImage.includes('url(');
      if (urlBg(el) || Array.from(el.querySelectorAll('*')).some(urlBg)) return undefined;
      kind = 'role-img';
    }
    const texts = Array.from(el.querySelectorAll('text, foreignObject')).filter((t) =>
      t.closest('svg'),
    );
    return {
      id: idOf(el),
      selector: selectorOf(el),
      name: name.length > 120 ? `${name.slice(0, 119)}…` : name,
      kind,
      ...(parts ? { parts } : {}),
      textIds: texts.slice(0, 200).map((t) => idOf(t)),
    };
  };
  /** Containers whose shapes are never drawn where they stand (#562). */
  const NOT_DRAWN = new Set([
    'defs',
    'clippath',
    'mask',
    'marker',
    'pattern',
    'symbol',
    'text',
    'foreignobject',
  ]);
  const PART_TAGS = 'path, line, polyline, polygon, circle, ellipse, rect';
  const graphicParts = (id: number, max: number): GraphicPart[] | null => {
    const svg = byId.get(id);
    if (!svg || !svg.isConnected || svg.localName !== 'svg') return null;
    const box = svg.getBoundingClientRect();
    const whole = box.width * box.height;
    if (whole <= 0) return null;
    const shapes = Array.from(svg.querySelectorAll(PART_TAGS));
    if (shapes.length > max) return null;
    const out: GraphicPart[] = [];
    for (const el of shapes) {
      let hidden = false;
      const hints: string[] = [];
      for (let a: Element | null = el; a && a !== svg; a = a.parentElement) {
        if (NOT_DRAWN.has(a.localName.toLowerCase())) hidden = true;
        hints.push(a.getAttribute('class') ?? '', a.id);
      }
      if (hidden) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) === 0)
        continue;
      const r = el.getBoundingClientRect();
      if (r.width + r.height <= 0) continue;
      const stroked =
        cs.stroke !== 'none' &&
        (parseFloat(cs.strokeWidth) || 0) > 0 &&
        Number(cs.strokeOpacity) > 0;
      const filled = el.localName !== 'line' && cs.fill !== 'none' && Number(cs.fillOpacity) > 0;
      if (!stroked && !filled) continue;
      // Cut just past the longest length read, so a longer one reads as not straight.
      const geometry = (attr: string) => (el.getAttribute(attr) ?? '').slice(0, 4001);
      const part: GraphicPart = {
        id: idOf(el),
        tag: el.localName as GraphicPart['tag'],
        fill: filled ? cs.fill : '',
        stroke: stroked ? cs.stroke : '',
        hints: hints.join(' ').slice(0, 300).toLowerCase(),
        width: r.width,
        height: r.height,
        area: Math.min(1, (r.width * r.height) / whole),
      };
      if (el.localName === 'path') part.path = geometry('d');
      else if (el.localName === 'polyline' || el.localName === 'polygon')
        part.points = geometry('points');
      else if (el.localName === 'line') {
        const l = el as SVGLineElement;
        part.line = [
          l.x1.baseVal.value,
          l.y1.baseVal.value,
          l.x2.baseVal.value,
          l.y2.baseVal.value,
        ];
      }
      out.push(part);
    }
    return out;
  };
  const graphicCandidates = (max: number): GraphicCandidate[] => {
    renderCache.clear();
    const out: GraphicCandidate[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !el.matches(GRAPHIC_SELECTOR)) continue;
      const c = graphicCandidate(el);
      if (c) out.push(c);
    }
    return out;
  };

  // --- SC 1.4.13: hover and focus triggers (#211) -----------------------------------------------
  /** Lower comes first: tooltips before menus, shared sources before engine-visual's own. */
  const SOURCE_RANK: Record<HoverTriggerSource, number> = {
    css: 0,
    describedby: 1,
    'data-attr': 2,
    'role-tooltip': 3,
    popover: 4,
    listener: 5,
    'nested-list': 6,
    haspopup: 7,
  };
  const classKey = (el: Element | null | undefined): string =>
    el ? `${el.localName}.${Array.from(el.classList).sort().join('.')}` : '';
  /** The document or open shadow root the element is in: where its ID references resolve. */
  const rootOf = (el: Element): Document | ShadowRoot => el.getRootNode() as Document | ShadowRoot;
  const byIdIn = (el: Element, id: string): Element | null => {
    const root = rootOf(el);
    return typeof root.getElementById === 'function' ? root.getElementById(id) : null;
  };
  /** In a closed shadow root (or one inside it): page scripts can't read it, so it isn't tested. */
  const inClosedRoot = (el: Element): boolean => {
    let root: Node = el.getRootNode();
    while (root instanceof ShadowRoot) {
      if (root.host.shadowRoot !== root) return true;
      root = root.host.getRootNode();
    }
    return false;
  };
  /** What kind of content the trigger points at, for its component signature. */
  const contentKind = (el: Element, source: HoverTriggerSource): string => {
    if (source === 'describedby' || source === 'role-tooltip') {
      const ref = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).find(Boolean);
      const d = ref ? byIdIn(el, ref) : null;
      return d ? `${classKey(d)}[${d.getAttribute('role') ?? ''}]` : '';
    }
    if (source === 'data-attr') {
      return ['data-tooltip', 'data-tippy-content', 'data-bs-toggle']
        .filter((a) => el.hasAttribute(a))
        .join(',');
    }
    if (source === 'nested-list' || source === 'haspopup') return classKey(el.parentElement);
    return '';
  };
  const usable = (el: Element | null): el is Element =>
    !!el &&
    el !== document.body &&
    el.isConnected &&
    !inClosedRoot(el) &&
    H.isVisible(el) &&
    isRendered(el);
  const hoverCandidates = (shared: SharedHoverTrigger[], max: number): HoverTrigger[] => {
    renderCache.clear();
    const found: { el: Element; source: HoverTriggerSource; order: number }[] = [];
    const seen = new Set<Element>();
    let order = 0;
    const add = (el: Element | null, source: HoverTriggerSource) => {
      if (!usable(el) || seen.has(el)) return;
      seen.add(el);
      found.push({ el, source, order: order++ });
    };
    for (const t of shared) add(H.query(t.selector), t.source);
    const all = (sel: string): Element[] => {
      try {
        return Array.from(document.body.querySelectorAll(sel));
      } catch {
        return [];
      }
    };
    // `aria-describedby` inside open shadow roots (web components, #211 lead 1), resolved in the
    // element's own root as the browser does. The shared discovery covers the document.
    for (const el of S.elements(document, '[aria-describedby]')) {
      if (!S.inShadow(el)) continue;
      const refs = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      if (
        refs.some((r) => {
          const d = byIdIn(el, r);
          return !!d && !H.isVisible(d);
        })
      )
        add(el, 'describedby');
    }
    // A hidden tooltip that no aria-describedby points at: the element that names it, else the
    // element just before it, else its parent (the host, at the top of a shadow root). Open
    // shadow roots too, with IDs resolved in the tooltip's own root.
    for (const tip of S.elements(document, '[role="tooltip"]')) {
      if (H.isVisible(tip)) continue;
      const id = tip.id;
      const root = rootOf(tip);
      if (id && root.querySelector(`[aria-describedby~="${H.escape(id)}"]`)) continue;
      const named = id
        ? root.querySelector(
            `[aria-labelledby~="${H.escape(id)}"], [aria-controls~="${H.escape(id)}"], [aria-details="${H.escape(id)}"]`,
          )
        : null;
      const prev = tip.previousElementSibling;
      add(named ?? (usable(prev) ? prev : S.parent(tip)), 'role-tooltip');
    }
    for (const el of all('[interestfor]')) add(el, 'popover');
    for (const el of all('[popovertarget]')) {
      const target = document.getElementById(el.getAttribute('popovertarget') ?? '');
      if (target?.getAttribute('popover') === 'hint') add(el, 'popover');
    }
    for (const el of Array.from(window.__ca11yHoverListened ?? [])) add(el, 'listener');
    const menus = 'nav, header, [role="navigation"], [role="banner"], [role="menubar"]';
    for (const el of all('[aria-haspopup]:not([aria-haspopup="false"])')) {
      if (el.closest(menus)) add(el, 'haspopup');
    }
    found.sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || a.order - b.order);
    return found.slice(0, max).map(({ el, source }) => {
      // Inside a web component, its tag is part of the component: two components' inner
      // buttons with the same classes are not copies of each other.
      const root = rootOf(el);
      const scope = root instanceof ShadowRoot ? `${root.host.localName}>` : '';
      return {
        id: idOf(el),
        // `host >>> path` inside a shadow root; the plain selector in the top document.
        selector: H.deepSelector(el),
        source,
        signature: `${source}|${scope}${classKey(el)}|${contentKind(el, source)}`,
      };
    });
  };
  /**
   * How many elements with their own hover or focus listener sit in a closed shadow root: they
   * are likely triggers whose content page scripts can't read, so they aren't tested.
   */
  const hoverClosedCount = (): number =>
    Array.from(window.__ca11yHoverListened ?? []).filter((el) => el.isConnected && inClosedRoot(el))
      .length;
  /**
   * The element hit at a viewport point, inside open shadow roots too: `elementFromPoint` on the
   * document stops at the host, so each open root is asked in turn.
   */
  const deepHit = (x: number, y: number): Element | null => {
    let hit = document.elementFromPoint(x, y);
    for (let depth = 0; hit?.shadowRoot && depth < 32; depth++) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };

  const hoverRects = (
    id: number,
  ): { box: Box; firstLine?: Box; viewport: { width: number; height: number } } | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const line = Array.from(el.getClientRects()).find((l) => l.width >= 1 && l.height >= 1);
    return {
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
      ...(line
        ? { firstLine: { x: line.x, y: line.y, width: line.width, height: line.height } }
        : {}),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  };
  const firstHit = (
    id: number,
    points: { x: number; y: number }[],
  ): { x: number; y: number } | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    for (const p of points) {
      const hit = deepHit(p.x, p.y);
      if (hit && C.contains(el, hit)) return { x: p.x, y: p.y };
    }
    return undefined;
  };
  const isHovered = (id: number): boolean => {
    const el = byId.get(id);
    return !!el && el.isConnected && el.matches(':hover');
  };
  const boxNow = (id: number): Box | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };
  const TABBABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const tabbable = (c: Element | null | undefined): boolean =>
    !!c &&
    c.matches(TABBABLE) &&
    (c as HTMLElement).tabIndex >= 0 &&
    !(c as HTMLButtonElement).disabled &&
    !C.closest(c, '[inert]') &&
    H.isVisible(c);
  // Composed (S.*, C.*) so a trigger in a web component, or a host whose button is in its open
  // shadow root, gets the control a keyboard user would focus.
  const keyboardTarget = (id: number): number | undefined => {
    const el = byId.get(id);
    if (!el) return undefined;
    if (tabbable(el)) return id;
    for (let p = S.parent(el); p && p !== document.body; p = S.parent(p)) {
      if (tabbable(p)) return idOf(p);
    }
    const control = (el.closest('label') as HTMLLabelElement | null)?.control ?? null;
    if (control && tabbable(control)) return idOf(control);
    const inside = [
      ...(el.shadowRoot ? S.elements(el.shadowRoot, TABBABLE) : []),
      ...S.elements(el, TABBABLE),
    ].find((c) => tabbable(c));
    return inside ? idOf(inside) : undefined;
  };
  const hasFocus = (id: number): boolean => {
    const el = byId.get(id);
    const active = H.deepActive();
    return !!el && !!active && C.contains(el, active);
  };
  const pathMisses = (
    points: { x: number; y: number }[],
    triggerId: number,
    contentIds: number[],
  ): number => {
    const trigger = byId.get(triggerId);
    const contents = contentIds.map((i) => byId.get(i)).filter((e): e is Element => !!e);
    let misses = 0;
    for (const p of points) {
      const inView = p.x >= 0 && p.y >= 0 && p.x < window.innerWidth && p.y < window.innerHeight;
      const hit = inView ? deepHit(p.x, p.y) : null;
      const on =
        !!hit &&
        ((!!trigger && C.contains(trigger, hit)) || contents.some((c) => C.contains(c, hit)));
      if (!on) misses++;
    }
    return misses;
  };
  /** The raw style attribute of each lifted element (null when there was none). */
  const lifted = new Map<HTMLElement, string | null>();
  const wrapsOther = (list: number[]): boolean[] =>
    list.map((id) => {
      const el = byId.get(id);
      return list.some((o) => {
        const other = byId.get(o);
        return !!el && o !== id && !!other && C.contains(el, other);
      });
    });
  const nestedWith = (id: number, others: number[]): boolean => {
    const el = byId.get(id);
    if (!el) return false;
    return others.some((o) => {
      const other = byId.get(o);
      return !!other && other !== el && (C.contains(el, other) || C.contains(other, el));
    });
  };

  const setLifted = (list: number[], lift: boolean) => {
    for (const id of list) {
      const el = byId.get(id) as HTMLElement | undefined;
      if (!el?.style) continue;
      if (lift) {
        if (!lifted.has(el)) lifted.set(el, el.getAttribute('style'));
        el.style.setProperty('visibility', 'hidden', 'important');
      } else if (lifted.has(el)) {
        restoreStyleAttr(el, lifted.get(el) ?? null);
        lifted.delete(el);
      }
    }
  };

  const viewportBox = (id: number): Box | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };

  const textViewportBox = (id: number, part?: ContrastCandidate['part']): Box | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // Scrolling moves the frames too, so their offset is read after it.
    const shift = C.frame(el);
    if (part === 'placeholder' || part === 'before' || part === 'after') {
      const b =
        part === 'placeholder'
          ? contentBox(el)
          : generatedBox(el, part === 'before' ? '::before' : '::after');
      return b && b.width >= 1 && b.height >= 1
        ? { x: b.x + shift.x, y: b.y + shift.y, width: b.width, height: b.height }
        : undefined;
    }
    return ownTextBox(el, shift);
  };
  /** The union of the element's own text line boxes, in its viewport shifted by `shift`. */
  const ownTextBox = (el: Element, shift: { x: number; y: number }): Box | undefined => {
    let union: Box | undefined;
    for (const t of ownText(el)) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const fr of Array.from(range.getClientRects())) {
        if (fr.width < 1 || fr.height < 1) continue;
        const r = { x: fr.x + shift.x, y: fr.y + shift.y, width: fr.width, height: fr.height };
        union = union
          ? {
              x: Math.min(union.x, r.x),
              y: Math.min(union.y, r.y),
              width: Math.max(union.x + union.width, r.x + r.width) - Math.min(union.x, r.x),
              height: Math.max(union.y + union.height, r.y + r.height) - Math.min(union.y, r.y),
            }
          : r;
      }
    }
    return union;
  };
  const ownTextBoxNow = (id: number): Box | undefined => {
    const el = byId.get(id);
    return el && el.isConnected ? ownTextBox(el, C.frame(el)) : undefined;
  };

  const frameBounds = (id: number): Box | undefined => {
    const el = byId.get(id);
    return el && el.isConnected ? C.frame(el).bounds : undefined;
  };

  const viewportSize = () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  });

  /** In the top layer: a modal dialog or an open popover. */
  const inTopLayer = (el: Element): boolean => {
    try {
      return el.matches(':modal, :popover-open');
    } catch {
      // A browser without those selectors.
      return el.matches('dialog[open]');
    }
  };

  const controlView = (id: number): { box: Box; bounds: Box } | undefined => {
    const box = viewportBox(id);
    const el = byId.get(id);
    if (!box || !el) return undefined;
    let left = 0;
    let top = 0;
    let right = document.documentElement.clientWidth;
    let bottom = document.documentElement.clientHeight;
    // Composed parents: a field in a shadow root is cut by the containers around its host too.
    for (let a = C.parent(el); a && a !== document.documentElement; a = C.parent(a)) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const r = a.getBoundingClientRect();
        // The padding box: inside the borders, without scrollbars.
        const x = r.left + a.clientLeft;
        const y = r.top + a.clientTop;
        left = Math.max(left, x);
        top = Math.max(top, y);
        right = Math.min(right, x + a.clientWidth);
        bottom = Math.min(bottom, y + a.clientHeight);
      }
      // Ancestors above the top layer or a fixed box don't clip it.
      if (inTopLayer(a) || cs.position === 'fixed') break;
    }
    return {
      box,
      bounds: {
        x: left,
        y: top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      },
    };
  };

  const focus = (id: number) => (byId.get(id) as HTMLElement | undefined)?.focus?.();
  const blur = () => (document.activeElement as HTMLElement | null)?.blur?.();
  const blurIfFocused = (id: number): boolean => {
    const el = byId.get(id);
    const active = document.activeElement;
    if (!el || !active || active === document.body || !el.contains(active)) return false;
    (active as HTMLElement).blur?.();
    return true;
  };
  const undoState: Array<() => void> = [];
  const restoreState = () => {
    for (const undo of undoState.splice(0).reverse()) undo();
  };
  const flipState = (id: number): boolean => {
    restoreState();
    const el = byId.get(id) as HTMLInputElement | undefined;
    if (!el || el.localName !== 'input') return false;
    if (el.type === 'range') {
      const prev = el.value;
      const min = el.min === '' ? 0 : Number(el.min);
      const max = el.max === '' ? 100 : Number(el.max);
      el.value = String(Number(prev) <= min ? max : min);
      undoState.push(() => {
        el.value = prev;
      });
      return el.value !== prev;
    }
    if (el.type !== 'checkbox' && el.type !== 'radio') return false;
    // Checking a radio button unchecks the others in its group: remember them all.
    const root = el.getRootNode() as Document | ShadowRoot;
    const group =
      el.type === 'radio' && el.name
        ? Array.from(root.querySelectorAll('input[type="radio"]')).filter(
            (r) => (r as HTMLInputElement).name === el.name,
          )
        : [el];
    const saved = group.map((r) => [r, (r as HTMLInputElement).checked] as const);
    undoState.push(() => {
      for (const [r, was] of saved) (r as HTMLInputElement).checked = was;
    });
    el.checked = !el.checked;
    return true;
  };

  let savedScroll: Array<[Element, number, number]> = [];
  let savedWindowScroll: [number, number] = [0, 0];
  let savedFrameScroll: Array<[Window, number, number]> = [];
  const saveScroll = () => {
    savedWindowScroll = [window.scrollX, window.scrollY];
    savedScroll = [];
    // Scrollers in shadow roots and frames too: text there is scrolled into view as well.
    const els = new Set([
      ...Array.from(document.querySelectorAll('*')),
      ...C.elements().filter((el) => C.root(el) !== document),
    ]);
    for (const el of els) {
      if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
        savedScroll.push([el, el.scrollLeft, el.scrollTop]);
    }
    savedFrameScroll = [];
    for (const d of C.frameDocuments()) {
      const v = d.defaultView;
      if (v) savedFrameScroll.push([v, v.scrollX, v.scrollY]);
    }
  };
  const restoreScroll = () => {
    for (const [el, left, top] of savedScroll) {
      if (el.isConnected && (el.scrollLeft !== left || el.scrollTop !== top))
        el.scrollTo({ left, top, behavior: 'instant' });
    }
    for (const [v, x, y] of savedFrameScroll) {
      if (!v.closed && (v.scrollX !== x || v.scrollY !== y))
        v.scrollTo({ left: x, top: y, behavior: 'instant' });
    }
    const [x, y] = savedWindowScroll;
    if (window.scrollX !== x || window.scrollY !== y)
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
  };

  const HIDE_STYLE_ID = 'ca11y-visual-hide';
  const GLYPHS_OFF =
    '{color:transparent!important;-webkit-text-fill-color:transparent!important;' +
    'text-decoration-color:transparent!important;transition:none!important}';
  // One attribute per part (#188): only that part's glyphs change between the two shots.
  const HIDE_CSS =
    `[data-ca11y-hide]${GLYPHS_OFF}` +
    `[data-ca11y-hide-placeholder]::placeholder${GLYPHS_OFF}` +
    `[data-ca11y-hide-before]::before${GLYPHS_OFF}` +
    `[data-ca11y-hide-after]::after${GLYPHS_OFF}` +
    // Gradient text: without its background nothing is painted in the glyphs; with a magenta fill
    // instead, the glyphs show wherever they are, even where the gradient matches the page.
    '[data-ca11y-hide-gradient]{background:none!important;transition:none!important}' +
    '[data-ca11y-hide-mask]{background:none!important;-webkit-text-fill-color:#f0f!important;' +
    'transition:none!important}' +
    // Gradient text's background over the whole box: the color each glyph pixel is filled with.
    '[data-ca11y-hide-unclip]{-webkit-background-clip:border-box!important;' +
    'background-clip:border-box!important;text-shadow:none!important;transition:none!important}';
  /** Shadow roots and frame documents that already have the hide rule. */
  const hideRoots = new WeakSet<Node>();
  /**
   * A document's style sheet doesn't reach into shadow roots, and each frame has its own, so the
   * rule is added to the root the element is in. Adopted, not a <style> element, so no node is
   * added next to the component's own content (where it could change `:last-child` and the like
   * between the two shots).
   */
  const addHideRule = (root: Document | ShadowRoot) => {
    if (hideRoots.has(root)) return;
    hideRoots.add(root);
    const doc = root.nodeType === 9 ? (root as Document) : (root.ownerDocument ?? document);
    try {
      const Sheet = (doc.defaultView ?? window).CSSStyleSheet;
      const sheet = new Sheet();
      sheet.replaceSync(HIDE_CSS);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } catch {
      const s = doc.createElement('style');
      s.textContent = HIDE_CSS;
      (root.nodeType === 9 ? (doc.head ?? doc.documentElement) : root).appendChild(s);
    }
  };
  const setHidden = (id: number, hidden: boolean, part?: HidePart) => {
    if (!document.getElementById(HIDE_STYLE_ID)) {
      const s = document.createElement('style');
      s.id = HIDE_STYLE_ID;
      s.textContent = HIDE_CSS;
      document.head.appendChild(s);
    }
    const el = byId.get(id);
    if (!el) return;
    const root = C.root(el);
    if (root !== document) addHideRule(root);
    const attr = part ? `data-ca11y-hide-${part}` : 'data-ca11y-hide';
    if (hidden) el.setAttribute(attr, '');
    else el.removeAttribute(attr);
  };

  // The raw style attribute (null when there was none), so restoring puts back the exact text:
  // a CSSOM round trip rewrites it (adds ';', leaves an empty style="") and pages can notice.
  const savedFonts = new Map<HTMLElement, string | null>();
  const scaleFonts = (factor: number) => {
    // Root and body too, so rem-based sizes grow like they do with the browser's text size setting.
    const els = [document.documentElement, document.body, ...all()].filter(
      (e): e is HTMLElement => e instanceof HTMLElement,
    );
    const styles = els.map((e) => getComputedStyle(e));
    const sizes = styles.map((cs) => parseFloat(cs.fontSize));
    // Mirrors `scaledLineHeight` (text-size.ts), which the page can't import: a line height in px
    // doesn't follow a forced font size, so it is scaled too ("normal" follows the font).
    const lines = styles.map((cs) => {
      if (!cs.lineHeight.endsWith('px')) return undefined;
      const px = Number(cs.lineHeight.slice(0, -2));
      return Number.isFinite(px) && px > 0 ? px * factor : undefined;
    });
    els.forEach((e, i) => {
      const size = sizes[i];
      if (!size) return;
      if (!savedFonts.has(e)) savedFonts.set(e, e.getAttribute('style'));
      e.style.setProperty('font-size', `${size * factor}px`, 'important');
      const line = lines[i];
      if (line) e.style.setProperty('line-height', `${line}px`, 'important');
    });
  };
  const restoreFonts = () => {
    for (const [e, attr] of savedFonts) restoreStyleAttr(e, attr);
    savedFonts.clear();
  };

  const normText = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();
  /** Links and disclosure controls that can lead to a box's full text. */
  const LEADS_TO_TEXT = 'a[href], [aria-expanded], summary';
  const truncationFacts = (id: number, max: number): TruncationFacts | undefined => {
    renderCache.clear();
    const box = byId.get(id);
    if (!box || !box.isConnected) return undefined;
    const fullText = normText(box.textContent);
    const titles: string[] = [];
    let controller: TruncationFacts['controller'];
    for (let n: Element | null = box; n && !isTopRoot(n); n = C.parent(n)) {
      const title = n.getAttribute('title');
      if (title && title.trim()) titles.push(title);
      if (!controller && n.id) {
        try {
          const sel = `[aria-expanded][aria-controls~="${H.escape(n.id)}"]`;
          const c = C.root(n).querySelector(sel);
          const selector = c && H.isVisible(c) && isRendered(c) ? C.selector(c) : '';
          if (c && selector) controller = { selector, text: normText(c.textContent).slice(0, 200) };
        } catch {
          // An id CSS can't escape: no controller.
        }
      }
    }
    // The link or control right after the box, or after an ancestor when the box is last.
    const leadOf = (el: Element): TruncationFacts['next'] => {
      let target: Element | null = el.matches(LEADS_TO_TEXT) ? el : null;
      if (!target) {
        const inner = el.querySelectorAll(LEADS_TO_TEXT);
        const only = inner.length === 1 ? (inner[0] ?? null) : null;
        if (only && normText(only.textContent) === normText(el.textContent)) target = only;
      }
      if (!target || !H.isVisible(target) || !isRendered(target)) return undefined;
      const selector = C.selector(target);
      if (!selector) return undefined;
      const kind = target.matches('[aria-expanded], summary') ? 'expander' : 'link';
      return { kind, selector, text: normText(target.textContent).slice(0, 200) };
    };
    let next: TruncationFacts['next'];
    let from: Element | null = box;
    for (let depth = 0; from && depth <= 2 && !next; depth++) {
      let sib = from.nextElementSibling;
      while (sib && (SKIP_TEXT.has(sib.tagName) || !H.isVisible(sib))) sib = sib.nextElementSibling;
      if (sib) {
        next = leadOf(sib);
        break;
      }
      from = from.parentElement;
      if (!from || isTopRoot(from)) break;
    }
    // The same text shown in full elsewhere: first a cheap count over the whole page.
    let elsewhere: TruncationFacts['elsewhere'];
    const page = normText(document.body?.textContent).toLowerCase();
    const needle = fullText.toLowerCase();
    const first = needle ? page.indexOf(needle) : -1;
    if (first >= 0 && page.indexOf(needle, first + 1) >= 0) {
      const shownInFull = (el: Element): boolean => {
        for (let n: Element | null = el; n && !isTopRoot(n); n = C.parent(n)) {
          if (!isHtml(n)) continue;
          const cs = C.style(n);
          if (clips(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) return false;
          if (clips(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return false;
        }
        return true;
      };
      let seen = 0;
      for (const el of C.elements()) {
        if (++seen > max) break;
        if (el === box || C.contains(el, box) || C.contains(box, el)) continue;
        if (SKIP_TEXT.has(el.tagName) || (el.textContent ?? '').length < needle.length) continue;
        if (!normText(el.textContent).toLowerCase().includes(needle)) continue;
        if (!H.isVisible(el) || !isRendered(el) || !shownInFull(el)) continue;
        const selector = C.selector(el);
        if (selector) {
          elsewhere = { selector };
          break;
        }
      }
    }
    return {
      fullText,
      titles,
      ...(next ? { next } : {}),
      ...(controller ? { controller } : {}),
      ...(elsewhere ? { elsewhere } : {}),
    };
  };

  const ZOOM_IN_KEYS: [string, KeyboardEventInit][] = [
    ['Ctrl+=', { key: '=', code: 'Equal', keyCode: 187, ctrlKey: true }],
    ['Ctrl++', { key: '+', code: 'Equal', keyCode: 187, ctrlKey: true, shiftKey: true }],
    ['Ctrl+Numpad+', { key: '+', code: 'NumpadAdd', keyCode: 107, ctrlKey: true }],
    ['Cmd+=', { key: '=', code: 'Equal', keyCode: 187, metaKey: true }],
    ['Cmd++', { key: '+', code: 'Equal', keyCode: 187, metaKey: true, shiftKey: true }],
  ];
  const zoomShortcuts = (): ZoomShortcutProbe => {
    const target = document.body ?? document.documentElement;
    const blockedKeys: string[] = [];
    for (const [name, init] of ZOOM_IN_KEYS) {
      const opts = { bubbles: true, cancelable: true, composed: true, ...init };
      const down = new KeyboardEvent('keydown', opts);
      target.dispatchEvent(down);
      target.dispatchEvent(new KeyboardEvent('keyup', opts));
      if (down.defaultPrevented) blockedKeys.push(name);
    }
    const wheel = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: true,
      deltaY: -100,
      deltaMode: 0,
      clientX: Math.round(window.innerWidth / 2),
      clientY: Math.round(window.innerHeight / 2),
    });
    target.dispatchEvent(wheel);
    return { blockedKeys, wheelBlocked: wheel.defaultPrevented };
  };

  const SPACING_ID = 'ca11y-visual-text-spacing';
  // WCAG 1.4.12 metrics, as in the W3C-referenced text spacing bookmarklet.
  // The same text as TEXT_SPACING_CSS (text-spacing-style.ts), which the runner injects into
  // replays of a recorded flow; this copy runs in the page, and a unit test keeps them equal.
  const SPACING_CSS =
    '*,*::before,*::after{line-height:1.5!important;letter-spacing:0.12em!important;word-spacing:0.16em!important}p{margin-bottom:2em!important}';
  /** The same values, for style attributes that set a property with !important ([property, value, only on]). */
  const SPACING_INLINE: [string, string, string?][] = [
    ['line-height', '1.5'],
    ['letter-spacing', '0.12em'],
    ['word-spacing', '0.16em'],
    ['margin-bottom', '2em', 'p'],
  ];
  const spacingStyles: Element[] = [];
  const spacingSheets: { root: ShadowRoot; sheet: CSSStyleSheet }[] = [];
  const spacingAttrs = new Map<HTMLElement, string | null>();
  const setTextSpacing = (on: boolean) => {
    document.getElementById(SPACING_ID)?.remove();
    for (const s of spacingStyles.splice(0)) s.remove();
    for (const { root, sheet } of spacingSheets.splice(0))
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== sheet);
    for (const [el, attr] of spacingAttrs) restoreStyleAttr(el, attr);
    spacingAttrs.clear();
    if (!on) return;
    const s = document.createElement('style');
    s.id = SPACING_ID;
    s.textContent = SPACING_CSS;
    document.head.appendChild(s);
    // A document's style sheet doesn't reach into shadow roots, and each frame has its own (#212).
    for (const doc of C.frameDocuments()) {
      const fs = doc.createElement('style');
      fs.textContent = SPACING_CSS;
      (doc.head ?? doc.documentElement).appendChild(fs);
      spacingStyles.push(fs);
    }
    for (const el of C.elements()) {
      const root = el.shadowRoot;
      if (root) {
        try {
          const sheet = new (el.ownerDocument.defaultView ?? window).CSSStyleSheet();
          sheet.replaceSync(SPACING_CSS);
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
          spacingSheets.push({ root, sheet });
        } catch {
          const rs = el.ownerDocument.createElement('style');
          rs.textContent = SPACING_CSS;
          root.appendChild(rs);
          spacingStyles.push(rs);
        }
      }
      // An inline !important beats every style sheet, ours too, so it gets the values inline.
      if (!isHtml(el) || !el.hasAttribute('style')) continue;
      for (const [prop, value, only] of SPACING_INLINE) {
        if (only && el.localName !== only) continue;
        if (el.style.getPropertyPriority(prop) !== 'important') continue;
        if (!spacingAttrs.has(el)) spacingAttrs.set(el, el.getAttribute('style'));
        el.style.setProperty(prop, value, 'important');
      }
    }
  };

  let visible = new Set<Element>();
  const shown = (el: Element): boolean => {
    if (!H.isVisible(el)) return false;
    const c = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    return c ? c.call(el, { opacityProperty: true, visibilityProperty: true }) : true;
  };
  // The top document and its open shadow roots (S.*), so a tooltip drawn inside a web component
  // is seen too (#211 lead 1). Closed shadow roots can't be read.
  const visibleScope = (): Element[] => S.elements(document);
  const snapshotVisible = () => {
    visible = new Set(visibleScope().filter(shown));
  };
  const newlyVisible = (): NewContent[] => {
    const fresh = visibleScope().filter((el) => !visible.has(el) && shown(el));
    const freshSet = new Set(fresh);
    const roots = fresh.filter((el) => {
      const parent = S.parent(el);
      return !parent || !freshSet.has(parent);
    });
    return roots
      .filter((el) => hasVisibleText(el) || el.querySelector('img, svg'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        // In-flow content only has its own ancestors underneath; anything else under it is covered.
        let obscures = false;
        for (const fx of [0.2, 0.5, 0.8]) {
          for (const fy of [0.2, 0.5, 0.8]) {
            const x = r.x + r.width * fx;
            const y = r.y + r.height * fy;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            // Only what is painted below the content counts: elements above it at this point
            // (an open menu or a sticky bar) cover the content, not the other way round. Asked of
            // the content's own root, so content in a shadow root isn't seen as its host.
            const stack = rootOf(el).elementsFromPoint(x, y);
            // (Content with pointer-events: none is not in the stack at all; then everything there
            // is treated as underneath, as before.)
            const at = stack.findIndex((n) => C.contains(el, n));
            const under = stack.slice(Math.max(at, 0)).find((n) => !C.contains(el, n));
            if (!under || under === document.body || under === document.documentElement) continue;
            if (C.contains(under, el)) continue;
            // Text only counts where the content overlaps its glyph line boxes: an element's
            // padding (e.g. space a heading reserves for a hover-revealed anchor icon) hides nothing.
            if (ownTextUnder(under, r) || under.matches(`${INTERACTIVE}, img`)) obscures = true;
          }
        }
        return {
          id: idOf(el),
          selector: H.deepSelector(el),
          box: pageBox(r),
          obscures,
          isError: !!C.closest(el, '[role="alert"], [aria-invalid="true"]'),
          live: !!C.closest(
            el,
            '[role="status"], [role="alert"], [role="log"], [aria-live="polite"], [aria-live="assertive"]',
          ),
        };
      });
  };
  const visibleIds = (list: number[]): boolean[] =>
    list.map((id) => {
      const el = byId.get(id);
      return !!el && el.isConnected && shown(el);
    });

  /** Nodes read per call of `hoverInk`: a fly-out holding a whole sitemap stays cheap. */
  const MAX_INK_NODES = 3_000;
  const INK_BOXES = 'img, svg, canvas, video, input, select, textarea, button, meter, progress';
  const hoverInk = (ids: number[]): Box | undefined => {
    renderCache.clear();
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    const add = (r: DOMRect) => {
      if (r.width < 1 || r.height < 1) return;
      x1 = Math.min(x1, r.left);
      y1 = Math.min(y1, r.top);
      x2 = Math.max(x2, r.right);
      y2 = Math.max(y2, r.bottom);
    };
    let read = 0;
    for (const id of ids) {
      const root = byId.get(id);
      if (!root || !root.isConnected || root.ownerDocument !== document) continue;
      const stack: Node[] = [root];
      while (stack.length && read < MAX_INK_NODES) {
        const n = stack.pop() as Node;
        read++;
        if (n.nodeType === Node.TEXT_NODE) {
          const parent = n.parentElement;
          if (!parent || !(n.textContent ?? '').trim()) continue;
          if (!isRendered(parent) || !H.isVisible(parent)) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of Array.from(range.getClientRects())) add(r);
          continue;
        }
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        const el = n as Element;
        if (SKIP_TEXT.has(el.tagName)) continue;
        if (el.matches(INK_BOXES)) {
          if (isRendered(el) && H.isVisible(el)) add(el.getBoundingClientRect());
          // An image or a drawing is one box; a button's text is read as text.
          if (!el.matches('button')) continue;
        }
        // A box that scrolls its own content shows the rest when scrolled: its box is what must
        // fit, not the lines inside it.
        const ox = C.style(el).overflowX;
        if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
          if (isRendered(el) && H.isVisible(el)) add(el.getBoundingClientRect());
          continue;
        }
        const sr = (el as HTMLElement).shadowRoot;
        if (sr) for (const c of Array.from(sr.childNodes)) stack.push(c);
        for (const c of Array.from(el.childNodes)) stack.push(c);
      }
    }
    if (!(x2 > x1) || !(y2 > y1)) return undefined;
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  };
  const pageExtent = () => {
    const root = document.documentElement;
    const mode = getComputedStyle(root).writingMode;
    return {
      width: root.clientWidth,
      height: root.clientHeight,
      scrollWidth: root.scrollWidth,
      scrollHeight: root.scrollHeight,
      vertical: mode.startsWith('vertical') || mode.startsWith('sideways'),
    };
  };

  // --- SC 1.4.1: links told apart from the text around them by color alone ---------------------
  const isInlineBox = (el: Element) => {
    const d = getComputedStyle(el).display;
    return d === 'inline' || d === 'contents';
  };
  /** The element itself when it is a block, else its nearest ancestor that is not inline. */
  const blockFrom = (el: Element | null): Element | null => {
    let n = el;
    while (n && n !== document.body && isInlineBox(n)) n = n.parentElement;
    return n;
  };
  const visibleSide = (width: string, style: string, color: string) =>
    parseFloat(width) > 0 &&
    style !== 'none' &&
    style !== 'hidden' &&
    !/^rgba\(.*,\s*0\)$/.test(color) &&
    color !== 'transparent';
  const hasBorder = (cs: CSSStyleDeclaration) =>
    visibleSide(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor) ||
    visibleSide(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor) ||
    visibleSide(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor) ||
    visibleSide(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor) ||
    cs.outlineStyle === 'auto' ||
    visibleSide(cs.outlineWidth, cs.outlineStyle, cs.outlineColor);
  const decorates = (cs: CSSStyleDeclaration) =>
    cs.textDecorationLine !== 'none' &&
    cs.textDecorationLine !== '' &&
    !/^rgba\(.*,\s*0\)$/.test(cs.textDecorationColor);
  /** `from` and its ancestors below `block`. */
  const chain = (from: Element, block: Element): Element[] => {
    const out: Element[] = [];
    for (let n: Element | null = from; n && n !== block; n = n.parentElement) out.push(n);
    return out;
  };
  const textStyle = (el: Element, block: Element, withDescendants: boolean): LinkTextStyle => {
    const cs = getComputedStyle(el);
    const fill = cs.getPropertyValue('-webkit-text-fill-color');
    const up = [...chain(el, block), block];
    let decorated = up.some((n) => decorates(getComputedStyle(n)));
    if (!decorated && withDescendants)
      decorated = Array.from(el.querySelectorAll('*')).some((n) => decorates(getComputedStyle(n)));
    return {
      color: fill && fill !== cs.color ? fill : cs.color,
      decorated,
      border: hasBorder(cs),
      boxShadow: cs.boxShadow !== 'none',
      textShadow: cs.textShadow !== 'none',
      background: cs.backgroundColor,
      backgroundImage: cs.backgroundImage !== 'none',
      fontWeight: Number(cs.fontWeight) || 400,
      fontStyle: cs.fontStyle,
      fontFamily: cs.fontFamily,
      fontSize: parseFloat(cs.fontSize) || 0,
      textTransform: cs.textTransform,
      fontVariantCaps: cs.fontVariantCaps,
      repainted: chain(el, block).some((n) => {
        const s = getComputedStyle(n);
        return Number(s.opacity) < 1 || s.filter !== 'none' || s.mixBlendMode !== 'normal';
      }),
    };
  };
  const pseudoIcon = (el: Element, which: '::before' | '::after') => {
    const ps = getComputedStyle(el, which);
    const c = ps.content;
    if (!c || c === 'none' || c === 'normal' || ps.display === 'none') return false;
    // Visually hidden text ("opens in a new tab") is not a cue anyone sees.
    if (
      ps.visibility === 'hidden' ||
      Number(ps.opacity) === 0 ||
      parseFloat(ps.fontSize) === 0 ||
      /rect\(\s*0/.test(ps.clip) ||
      /inset\(\s*50%/.test(ps.clipPath)
    )
      return false;
    if (c !== '""' && c !== "''") return true;
    // An empty pseudo-element is a cue only when it paints something (a drawn underline or icon).
    return (
      ps.backgroundImage !== 'none' ||
      !/^rgba\(.*,\s*0\)$/.test(ps.backgroundColor) ||
      hasBorder(ps)
    );
  };
  const hasIcon = (el: Element) =>
    pseudoIcon(el, '::before') ||
    pseudoIcon(el, '::after') ||
    Array.from(el.querySelectorAll('img, svg, picture, canvas, [role="img"]')).some((i) => {
      const r = i.getBoundingClientRect();
      return r.width >= 4 && r.height >= 4 && isRendered(i) && H.isVisible(i);
    });
  const WORD = /[\p{L}\p{N}]{2}/u;
  const linkBlocks = new Map<number, Element>();

  const linkCandidates = (max: number): LinkCandidate[] => {
    renderCache.clear();
    const out: LinkCandidate[] = [];
    for (const a of Array.from(document.querySelectorAll('a[href], [role="link"]'))) {
      if (out.length >= max) break;
      if (getComputedStyle(a).display !== 'inline' || a.closest('svg')) continue;
      // A hover style must not be read as the resting one.
      if (a.matches(':hover')) continue;
      if (a.parentElement?.closest(INTERACTIVE)) continue;
      if (document.activeElement && a.contains(document.activeElement)) continue;
      const name = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!WORD.test(name) || !isRendered(a) || !H.isVisible(a)) continue;
      const block = blockFrom(a.parentElement);
      if (!block) continue;
      // Text in the same block (the same run of lines) that is not part of any control.
      const around: Text[] = [];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement;
        if (!parent || SKIP_TEXT.has(parent.tagName) || parent.closest(`${INTERACTIVE}, svg`))
          continue;
        if (!WORD.test(n.textContent ?? '') || blockFrom(parent) !== block) continue;
        if (!isRendered(parent) || !H.isVisible(parent)) continue;
        around.push(n as Text);
      }
      if (!around.length) continue;
      const linkRects = Array.from(a.getClientRects());
      const onLine = around.filter((t) => {
        const range = document.createRange();
        range.selectNodeContents(t);
        return Array.from(range.getClientRects()).some((r) =>
          linkRects.some((l) => {
            const overlap = Math.min(r.bottom, l.bottom) - Math.max(r.top, l.top);
            return overlap > 0.5 * Math.min(r.height, l.height);
          }),
        );
      });
      const chars = (t: Text) => (t.textContent ?? '').replace(/\s+/g, ' ').trim().length;
      const lineChars = onLine.reduce((n, t) => n + chars(t), 0);
      // The body text: the element that holds the most characters around the link, so a bold
      // "Note:" at the start of the line is not taken for it.
      const byParent = new Map<Element, number>();
      for (const t of around) {
        const p = t.parentElement as Element;
        byParent.set(p, (byParent.get(p) ?? 0) + chars(t));
      }
      const ref = [...byParent.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (!ref) continue;
      const id = idOf(a);
      linkBlocks.set(id, block);
      out.push({
        id,
        selector: H.selector(a),
        name: name.length > 60 ? `${name.slice(0, 59)}…` : name,
        inSentence: lineChars > name.length,
        link: textStyle(a, block, true),
        block: textStyle(block, block, false),
        text: textStyle(ref, block, false),
        textIsBlock: ref === block || !isInlineBox(ref),
        icon: hasIcon(a),
      });
    }
    return out;
  };
  const linkStyle = (
    id: number,
  ): { style: LinkTextStyle; hovered: boolean; focused: boolean } | undefined => {
    const el = byId.get(id);
    const block = linkBlocks.get(id);
    if (!el || !block || !el.isConnected) return undefined;
    return {
      style: textStyle(el, block, true),
      hovered: el.matches(':hover'),
      focused: !!document.activeElement && el.contains(document.activeElement),
    };
  };
  const linkPoint = (id: number): { x: number; y: number } | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = el.getClientRects()[0];
    if (!r || r.width < 1 || r.height < 1) return undefined;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return hit && el.contains(hit) ? { x, y } : undefined;
  };

  const probe: VisualProbe = {
    clipping,
    renderedTextIds,
    fontSizes,
    textBoxes,
    generatedTextBoxes,
    inlineSpacing,
    element,
    reflow,
    contentItems,
    click,
    toggleOpen,
    scrollLeftOf,
    setScrollLeft,
    fixedElements,
    tallFixedElements,
    pinnedBars,
    targets,
    unreadFrames,
    hitSamples,
    controlHits,
    overflowingNow,
    targetCircle,
    targetFixFacts,
    targetFixTrial,
    contrastCandidates,
    stateTextCandidates,
    stateTextStyle,
    stateChain,
    ownTextBoxNow,
    setTransitionsOff,
    nonTextCandidates,
    graphicCandidates,
    graphicParts,
    hoverCandidates,
    hoverClosedCount,
    hoverRects,
    firstHit,
    isHovered,
    boxNow,
    keyboardTarget,
    hasFocus,
    pathMisses,
    setLifted,
    wrapsOther,
    nestedWith,
    linkCandidates,
    linkStyle,
    linkPoint,
    viewportBox,
    textViewportBox,
    frameBounds,
    viewportSize,
    controlView,
    focus,
    blur,
    blurIfFocused,
    flipState,
    restoreState,
    saveScroll,
    restoreScroll,
    setHidden,
    scaleFonts,
    restoreFonts,
    truncationFacts,
    zoomShortcuts,
    setTextSpacing,
    clipsWithoutGenerated,
    paragraphCandidates,
    setParagraphSpacing,
    snapshotVisible,
    newlyVisible,
    visibleIds,
    hoverInk,
    pageExtent,
  };
  Object.defineProperty(window, '__ca11yVisual', { value: probe, configurable: true });
}

/**
 * Installs `window.__clearA11y`, `window.__ca11yComposed` and `window.__ca11yVisual` (idempotent).
 * Each child frame gets the shared helpers too, so elements in a same-origin frame get selectors
 * built the same way as the top document's. A frame that can't take them (detached, cross-origin
 * and gone) is skipped; its elements then have no selector and are not measured.
 */
export async function ensureProbe(page: Page): Promise<void> {
  await ensureHelpers(page);
  await Promise.all(
    page
      .frames()
      .filter((f) => f !== page.mainFrame())
      .map((f) => ensureFrameHelpers(f).catch(() => undefined)),
  );
  await page.evaluate(installComposedTree);
  await installShadowWalk(page);
  await installTargetPage(page);
  await page.evaluate(installVisualProbe);
}
