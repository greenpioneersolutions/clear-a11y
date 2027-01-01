import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const carouselKeyboardRule: RuleMeta = {
  id: 'widgets/carousel-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Carousels change slides with the keyboard and report the shown slide',
  description:
    'Changes the slide of each carousel with a click on its next control or a slide picker, then tries the same with the keyboard: Enter and Space on those controls, and Right Arrow. A carousel whose slides a click changes but no key does keeps keyboard users on the first slide (2.1.1). Slide pickers that mark the current slide with aria-current, aria-selected or aria-pressed, but keep marking another slide than the one shown, tell screen reader users the wrong slide (4.1.2).',
  fix: 'Follow the ARIA Authoring Practices carousel pattern: make previous, next and slide picker controls native <button> elements with names ("Next slide", "Slide 2 of 5"), and when the slide changes, move aria-current="true" (or aria-selected in a tablist) to the picker of the slide now shown.',
};

/** One way the engine tried to change the slide with the keyboard. */
export interface CarouselKeyTry {
  /** The control focused first (next control, picker, or the carousel itself for arrows). */
  control: string;
  key: string;
  changed: boolean;
}

export interface CarouselObservation {
  carousel: string;
  slideCount: number;
  /** The slide shown at load and which pickers are marked current then. */
  initial: { shown: number | null; marked: boolean[] };
  /** A click that changed the slide, and what the pickers said afterwards (null: no click did). */
  clicked: { control: string; before: number; after: number; marked: boolean[] } | null;
  keys: CarouselKeyTry[];
  /** Pickers, in slide order. */
  pickers: string[];
  /** The pickers mark the current slide with aria-current, aria-selected or aria-pressed. */
  pickerState: boolean;
}

const base = { ruleId: carouselKeyboardRule.id };
const ordinal = (i: number) => `slide ${i + 1}`;
const markedIndex = (marked: readonly boolean[]): number | null =>
  marked.filter(Boolean).length === 1 ? marked.indexOf(true) : null;

/**
 * Pure: judges one carousel.
 *
 * - `violation` (2.1.1): a click changed the slide, and neither Enter nor Space on its controls
 *   nor Right Arrow did.
 * - `violation` (4.1.2): the pickers mark one slide current with an ARIA state, and after a slide
 *   change they still mark the old one (or none), or at load they mark another slide than the one
 *   shown. Only when there is one picker per slide, so the mapping is certain.
 *
 * Auto-rotation (2.2.2) is visual/motion-without-pause's; links in hidden slides that still take
 * focus are keyboard/focus-invisible-run's; pickers built as tabs are the tabs contract's.
 */
export function evaluateCarousel(obs: CarouselObservation): Problem[] {
  const problems: Problem[] = [];
  if (obs.clicked && !obs.keys.some((k) => k.changed)) {
    const tried = [...new Set(obs.keys.map((k) => k.key))];
    problems.push({
      ...base,
      wcag: ['2.1.1'],
      tier: 'violation',
      confidence: 0.9,
      selector: obs.carousel,
      message: `A click on ${obs.clicked.control} moves this carousel from ${ordinal(obs.clicked.before)} to ${ordinal(obs.clicked.after)}, but ${tried.length ? `pressing ${tried.join(', ')} on its controls changes nothing` : 'none of its controls can take focus'}, so keyboard users only ever see ${ordinal(obs.clicked.before)}.`,
      data: { clicked: obs.clicked.control, keys: obs.keys },
    });
  }
  if (obs.pickerState && obs.pickers.length === obs.slideCount && obs.initial.shown !== null) {
    const atLoad = markedIndex(obs.initial.marked);
    if (atLoad !== null && atLoad !== obs.initial.shown) {
      problems.push({
        ...base,
        wcag: ['4.1.2'],
        tier: 'violation',
        confidence: 0.85,
        selector: obs.pickers[atLoad]!,
        message: `At load this carousel shows ${ordinal(obs.initial.shown)}, but its slide picker marks ${ordinal(atLoad)} as the current one, so screen readers announce the wrong slide.`,
        data: { shown: obs.initial.shown, marked: atLoad },
      });
    } else if (atLoad !== null && obs.clicked) {
      const after = markedIndex(obs.clicked.marked);
      if (after !== obs.clicked.after) {
        const stale = after === null ? null : obs.pickers[after]!;
        problems.push({
          ...base,
          wcag: ['4.1.2'],
          tier: 'violation',
          confidence: 0.9,
          selector: obs.pickers[obs.clicked.after]!,
          message: `After the carousel moves to ${ordinal(obs.clicked.after)}, its slide picker ${after === null ? 'marks no slide as current' : `still marks ${ordinal(after)} (${stale}) as current`}, so screen readers announce the wrong slide.`,
          data: { shown: obs.clicked.after, marked: after },
        });
      }
    }
  }
  return problems;
}
