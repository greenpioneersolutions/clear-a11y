import type { RuleMeta, Tier } from '@clear-a11y/core';

export const hoverContentNotHoverableRule: RuleMeta = {
  id: 'visual/hover-content-not-hoverable',
  engine: 'engine-visual',
  wcag: ['1.4.13'],
  tier: 'likely',
  title: 'Hover content disappears when the pointer moves onto it',
  description:
    'A tooltip or popup that appears on hover disappears when the pointer moves from the trigger onto it. People who use screen magnifiers move the pointer to read the popup, and lose it.',
  fix: 'Keep the popup open while the pointer is over the trigger or the popup: put both in one wrapper and listen for mouseleave on the wrapper, or close after a short delay that is cancelled when the pointer enters the popup. Avoid gaps between trigger and popup.',
};

export interface HoverHoverableInput {
  /** The popup appeared on pointer hover (not only on focus). */
  appearedOnHover: boolean;
  /** Still visible once the pointer reached the popup. */
  visibleWhenPointerOnContent: boolean;
}

/** Pure analysis for visual/hover-content-not-hoverable. */
export function detectHoverContentNotHoverable(input: HoverHoverableInput): boolean {
  return input.appearedOnHover && !input.visibleWhenPointerOnContent;
}

export interface HoverableFacts extends HoverHoverableInput {
  /**
   * Trigger and content touch or overlap along an edge, so the pointer path stayed inside their
   * two boxes all the way (`pointerPath(...).inside`).
   */
  pathInside: boolean;
  /**
   * Hit tests along that path, taken while the content was showing, found the trigger or the
   * content at every point: nothing else lay on the way.
   */
  pathClean: boolean;
}

/**
 * Pure tier for visual/hover-content-not-hoverable (#211 item 4). Content that vanished although
 * the pointer never left the trigger or the content is proven not hoverable (F95): `violation`.
 * With a gap between them, or something else on the way, the path is one reasonable path and the
 * finding stays `likely`. Undefined when the content stayed.
 */
export function classifyHoverable(f: HoverableFacts): Tier | undefined {
  if (!detectHoverContentNotHoverable(f)) return undefined;
  return f.pathInside && f.pathClean ? 'violation' : 'likely';
}
