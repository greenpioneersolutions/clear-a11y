import type { RuleMeta } from '@clear-a11y/core';

export const hintNotAssociatedRule: RuleMeta = {
  id: 'at/hint-not-associated',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Field hint not linked to its field',
  description:
    'Text next to a form field explains what to enter ("For example, JH 21 90 0A", "Must be at least 8 characters"), but the field doesn\'t reference it with aria-describedby. Sighted users read the hint; screen reader users who move from field to field hear only the label.',
  fix: 'Give the hint an id and add it to the field\'s aria-describedby: <p id="ni-hint">For example, JH 21 90 0A.</p> <input aria-describedby="ni-hint">. Or put the hint inside the <label>.',
};

/**
 * Wording that gives instructions for a field: an example, a format, a rule the value must follow,
 * or where to find it.
 */
const HINT =
  /\b(for example|format|must (be|contain|include|have|match|start|end|not)|should (be|contain|include|have)|((at least|at most|no more than|up to|maximum of|minimum of|between \d+ and) )?\d+ (or more |or fewer )?(characters|digits|letters|numbers|words)|dd\s?\/\s?mm|mm\s?\/\s?dd|yyyy|(you('ll| will)|you can) find (it|this|them)|it('ll| will| is) (be )?(on|in) your|as it appears on|we('ll| will) only use)\b|\be\.\s?g\./i;

/** True when the text reads like a field hint (an example, a format, a rule, where to find it). */
export function isHintText(text: string): boolean {
  const t = text.trim().replace(/\u2019/g, "'");
  return t.length >= 4 && t.length <= 200 && HINT.test(t);
}

export interface HintNotAssociatedInput {
  /** Text near the field, in its own form group and outside its label. */
  hint: string;
  /** The field's aria-describedby or aria-labelledby references the hint (or an element holding it). */
  associated: boolean;
}

/**
 * Pure analysis for at/hint-not-associated: hint-like text in the field's own group that the
 * field doesn't reference. Hints inside the label are part of the field's name, so the engine
 * doesn't pass them.
 */
export function detectHintNotAssociated(input: HintNotAssociatedInput): boolean {
  return !input.associated && isHintText(input.hint);
}
