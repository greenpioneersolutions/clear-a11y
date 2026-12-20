import type { RuleMeta } from '@clear-a11y/core';

export const labelNoTextRule: RuleMeta = {
  id: 'at/label-no-text',
  engine: 'engine-at',
  wcag: ['2.4.6'],
  tier: 'likely',
  title: 'Field label has no words',
  description:
    'A field has a label, but the label is only a symbol ("*", ":", an arrow or an emoji) or only a number ("1", "#2"). A screen reader announces "star, edit text" or "1, edit text", a voice control user has no word to say, and nobody is told what to enter. Fields with no label at all are at/field-no-label. Numbers on radio buttons and checkboxes (a rating scale), and on fields in a named group or a table row, take their meaning from the question or header, so they are not reported.',
  fix: 'Put the words for what to enter in the label ("Email address *"), not only the required marker or the step number. If a number matters, keep it next to the words ("Guest 2 name").',
};

export interface LabelNoTextInput {
  /** The accessible name, from a <label>, aria-labelledby or aria-label. */
  label: string;
  /** `choice`: a radio button, checkbox or switch. `field`: a text field or menu. */
  kind: 'field' | 'choice';
  /** Inside a <fieldset> with a <legend>, or a named role=group or radiogroup. */
  inNamedGroup: boolean;
  /** Inside a table row that has its own header or first-cell text. */
  inTableRow?: boolean;
}

export type LabelNoText = 'no-words' | 'number-only';

/** "1", "#2", "(3)", "4.", "5:" with an optional required marker: a number and nothing to say. */
const NUMBER_ONLY = /^[#(]?\d{1,6}[.):]?$/;

/**
 * Pure analysis for at/label-no-text. A label with no letters or digits says nothing about the
 * field. A label that is only a number says nothing either, unless the field is a choice or sits
 * in a named group or a table row whose question or header gives the number its meaning (rating
 * scales "1" to "5", one quantity field per product row).
 */
export function detectLabelNoText(input: LabelNoTextInput): LabelNoText | undefined {
  const label = input.label.replace(/\s+/g, ' ').trim();
  if (!label) return undefined;
  if (!/[\p{L}\p{N}]/u.test(label)) {
    if (input.kind === 'choice' && input.inNamedGroup) return undefined;
    return 'no-words';
  }
  if (input.kind === 'choice' || input.inNamedGroup || input.inTableRow) return undefined;
  const bare = label.replace(/[\s*]/g, '');
  return bare.length <= 10 && NUMBER_ONLY.test(bare) ? 'number-only' : undefined;
}
