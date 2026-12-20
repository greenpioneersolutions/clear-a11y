import type { RuleMeta } from '@clear-a11y/core';

export const reflowTwoDimensionalRule: RuleMeta = {
  id: 'visual/reflow-two-dimensional',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'needs-review',
  title: 'Horizontally scrolling region may not need two dimensions',
  description:
    'At 320 CSS px a region scrolls sideways (or an image-like element is wider than the viewport). SC 1.4.10 allows this only for content that needs a two-dimensional layout, such as data tables, maps, diagrams, code or toolbars. A person has to decide whether this content does.',
  fix: 'If the content can be read in one column, let it wrap (flex-wrap, grid with auto-fit, max-width: 100% on images). Keep horizontal scrolling only for content that truly needs two dimensions.',
};

export interface ReflowTwoDimensionalInput {
  clientWidth: number;
  scrollWidth: number;
  /**
   * The region is a data table, code, map, media or toolbar (SC exception), or such content inside
   * it is itself wider than the region (so it is what scrolls).
   */
  exempt: boolean;
  /**
   * The region is a carousel whose own "next" button really scrolls it: people move through it
   * one slide at a time without scrolling sideways (see `carouselMoved`).
   */
  workingCarousel?: boolean;
}

/**
 * Pure analysis: the region really scrolls sideways, nothing covered by the exception is what
 * makes it wide, and it isn't a carousel with working previous/next buttons.
 */
export function detectReflowTwoDimensional(input: ReflowTwoDimensionalInput): boolean {
  return input.scrollWidth > input.clientWidth + 1 && !input.exempt && !input.workingCarousel;
}

/** True when pressing the carousel's "next" button scrolled the region (pure). */
export function carouselMoved(before: number, after: number): boolean {
  return Math.abs(after - before) > 1;
}

/**
 * True when a button's name reads as a carousel's previous or next control (pure): the words
 * next, previous, prev, forward or back, or a single arrow or chevron character. Names longer
 * than 60 characters are not controls of this kind.
 */
export function isCarouselControlName(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (!n || n.length > 60) return false;
  if (CAROUSEL_ARROWS.has(n)) return true;
  return n
    .split(/[^a-z]+/)
    .some(
      (w) => w === 'next' || w === 'previous' || w === 'prev' || w === 'forward' || w === 'back',
    );
}

const CAROUSEL_ARROWS = new Set([
  '<',
  '>',
  '‹',
  '›',
  '«',
  '»',
  '←',
  '→',
  '❮',
  '❯',
  '◀',
  '▶',
  '⟨',
  '⟩',
]);

export const REFLOW_TWO_DIMENSIONAL_QUESTION =
  'At 320 CSS px wide, does this content need a two-dimensional layout (like a data table, map or diagram) to be understood?';

const NEXT_ARROWS = new Set(['>', '›', '»', '→', '❯', '▶', '⟩']);

/** True when a carousel control's name reads as "next" rather than "previous" (pure). */
export function isNextControlName(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (NEXT_ARROWS.has(n)) return true;
  return n.split(/[^a-z]+/).some((w) => w === 'next' || w === 'forward');
}
