import type { RuleMeta } from '@clear-a11y/core';

export const textSpacingControlLostRule: RuleMeta = {
  id: 'visual/text-spacing-control-lost',
  engine: 'engine-visual',
  wcag: ['1.4.12'],
  tier: 'violation',
  title: 'Control lost under text-spacing overrides',
  description:
    'With the WCAG text-spacing settings applied (line height 1.5, letter spacing 0.12em, word spacing 0.16em, paragraph spacing 2em), a link, button or field that could be clicked before is pushed outside a box that hides its overflow, or covered by other content. People who use a spacing stylesheet or extension lose that function.',
  fix: 'Let boxes that hold controls grow with their text: use min-height instead of height, avoid overflow: hidden on fixed-size containers, and place controls in the flow (or position them in em from content that grows) instead of at fixed offsets under positioned text.',
};

/**
 * What a point sampled on a control hit, from `document.elementFromPoint`:
 * - `hit`: the control itself, a descendant, or (checkbox, radio) its label.
 * - `clipped`: the point is outside an ancestor that hides its overflow (`hidden`, `clip`).
 * - `covered`: page content is drawn there (not an `overlay`).
 * - `scrolls`: outside an ancestor that people can scroll (`auto`, `scroll`): still reachable.
 * - `overlay`: covered by a fixed or sticky bar (it depends on the scroll position) or by a pop-up
 *   people put away (a box with a pop-up role, or a positioned box with controls of its own).
 * - `through`: an ancestor takes the point with no clipping box in between (`pointer-events`).
 * - `out`: outside the viewport, even after scrolling the window to the control.
 * Only `hit`, `clipped` and `covered` say anything; the others are not judged.
 */
export type HitOutcome = 'hit' | 'covered' | 'clipped' | 'scrolls' | 'overlay' | 'through' | 'out';

/** The box that hides a control's point, for the message and the tier. */
export interface ClipperInfo {
  id: number;
  selector: string;
  /** Has `text-overflow: ellipsis`: it shortens its content on purpose. */
  truncates: boolean;
}

/** One control's hit-test samples (in-page `controlHits`). */
export interface ControlHit {
  id: number;
  selector: string;
  /** Short HTML of the control, for the evidence. */
  html: string;
  /** Up to 12 points: a 3 x 3 grid at 20%, 50% and 80% of each of its first three line boxes. */
  outcomes: HitOutcome[];
  /** The first element drawn over a `covered` point. */
  coveredBy?: string;
  /** The nearest ancestor that hides a `clipped` point. */
  clippedBy?: ClipperInfo;
}

export interface LostControl {
  id: number;
  selector: string;
  html: string;
  tier: 'violation' | 'likely';
  /** What took the points: a clipping box, or content drawn over the control. */
  how: 'clipped' | 'covered';
  sampled: number;
  hit: number;
  lost: number;
  coveredBy?: string;
  clippedBy?: ClipperInfo;
}

const count = (h: ControlHit, o: HitOutcome): number => h.outcomes.filter((x) => x === o).length;

/**
 * Pure: the control could be clicked before the spacing was applied. At least one point hit it
 * and none was clipped, covered or taken by an ancestor. Points off screen, in a scrolling box or
 * under an overlay are not judged, so a control partly under a sticky header still counts.
 */
export function clickableAtRest(h: ControlHit): boolean {
  return (
    count(h, 'hit') > 0 &&
    count(h, 'covered') === 0 &&
    count(h, 'clipped') === 0 &&
    count(h, 'through') === 0
  );
}

/**
 * Pure: controls that were clickable at rest (`before`) and lose points with the spacing on
 * (`after`, matched by id).
 * - `violation`: no point hits it any more, and at least half of its points (two or more) are
 *   clipped or covered. It can't be clicked: SC 1.4.12 lost functionality.
 * - `likely`: it is still hit somewhere but two or more points are covered by other content, or
 *   nothing hits it and fewer than half of its points could be judged.
 * A control that is only partly clipped is left out: it can still be clicked where it shows, and
 * the text it loses is `visual/text-spacing-clipped`'s to report.
 */
export function findLostControls(
  before: readonly ControlHit[],
  after: readonly ControlHit[],
): LostControl[] {
  const atRest = new Set(before.filter(clickableAtRest).map((h) => h.id));
  const out: LostControl[] = [];
  for (const h of after) {
    if (!atRest.has(h.id)) continue;
    const sampled = h.outcomes.length;
    const hit = count(h, 'hit');
    const covered = count(h, 'covered');
    const clipped = count(h, 'clipped');
    const lost = covered + clipped;
    if (lost < 2) continue;
    let tier: LostControl['tier'] | undefined;
    if (hit === 0) tier = lost * 2 >= sampled ? 'violation' : 'likely';
    else if (covered >= 2) tier = 'likely';
    if (!tier) continue;
    const how = hit === 0 && clipped >= covered ? 'clipped' : 'covered';
    out.push({
      id: h.id,
      selector: h.selector,
      html: h.html,
      tier,
      how,
      sampled,
      hit,
      lost,
      ...(how === 'covered' && h.coveredBy ? { coveredBy: h.coveredBy } : {}),
      ...(how === 'clipped' && h.clippedBy ? { clippedBy: h.clippedBy } : {}),
    });
  }
  return out;
}

/**
 * Pure: the control measurement. With the spacing turned off again (`recheck`), each control
 * must be clickable at rest once more, or the loss came from something else (an animation, a
 * carousel turning, a script) and is dropped. A `violation` caused by a box that already hid
 * content without the spacing (`overflowedAtRest`: a carousel track, a scroller driven by
 * buttons) or that shortens its content with an ellipsis on purpose is lowered to `likely`: the
 * page may offer another way to the control.
 */
export function confirmLostControls(
  lost: readonly LostControl[],
  recheck: readonly ControlHit[],
  overflowedAtRest: ReadonlySet<number>,
): LostControl[] {
  const clickable = new Set(recheck.filter(clickableAtRest).map((h) => h.id));
  return lost
    .filter((l) => clickable.has(l.id))
    .map((l) =>
      l.tier === 'violation' &&
      l.clippedBy &&
      (l.clippedBy.truncates || overflowedAtRest.has(l.clippedBy.id))
        ? { ...l, tier: 'likely' as const }
        : l,
    );
}

/** The sentence for a finding. */
export function lostControlMessage(l: LostControl): string {
  const share = `${l.lost} of ${l.sampled} points tested on it`;
  if (l.how === 'clipped') {
    const box = l.clippedBy
      ? `${l.clippedBy.selector}, which hides its overflow`
      : 'a box that hides its overflow';
    return `With WCAG text spacing applied, ${l.selector} is pushed outside ${box} (${share} can't be clicked). People who need extra spacing can't see or use this control.`;
  }
  const by = l.coveredBy ? ` by ${l.coveredBy}` : ' by other content';
  return l.hit === 0
    ? `With WCAG text spacing applied, ${l.selector} is covered${by} (${share} land on something else). People who need extra spacing can't click this control.`
    : `With WCAG text spacing applied, part of ${l.selector} is covered${by} (${share} land on something else). People who need extra spacing may not see its label or may click the wrong thing.`;
}
