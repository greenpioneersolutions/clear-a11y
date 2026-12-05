import {
  compareSc,
  getSuccessCriterion,
  type WcagLevel,
  type WcagPrinciple,
} from '@clear-a11y/core';

/** A WCAG success criterion with its W3C "Understanding" link. Never its prose: we link to it. */
export interface ScRef {
  sc: string;
  title: string;
  level: WcagLevel;
  principle: WcagPrinciple;
  understanding: string;
}

/** Success criteria as references, sorted; unknown numbers are dropped. */
export function scRefs(scs: readonly string[]): ScRef[] {
  return [...new Set(scs)]
    .sort(compareSc)
    .map(getSuccessCriterion)
    .filter((c) => c !== undefined)
    .map((c) => ({
      sc: c.sc,
      title: c.title,
      level: c.level,
      principle: c.principle,
      understanding: c.understanding,
    }));
}

/** "2.4.7 Focus Visible (Level AA)". */
export const scLabel = (c: ScRef) => `${c.sc} ${c.title} (Level ${c.level})`;

/** Shown with every answer: what a clean result does and does not mean. */
export const NOT_CONFORMANCE =
  'Clear A11Y findings show barriers it detected. No findings, or a clean re-scan, means only that these checks found nothing: it does not show that a page meets WCAG. Automated checks cover part of WCAG, so test key flows by hand too.';
