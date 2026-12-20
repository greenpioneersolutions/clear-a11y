import type { RuleMeta } from '@clear-a11y/core';
import {
  detectColorOnly,
  type ColorFamily,
  type ErrorChannel,
  type ErrorColorOnlyInput,
} from './error-color-only.js';

export const validColorOnlyRule: RuleMeta = {
  id: 'states/valid-color-only',
  engine: 'engine-states',
  wcag: ['1.4.1'],
  tier: 'needs-review',
  title: 'Valid answer shown by colour alone',
  description:
    'After submitting a form, a field is marked as accepted only by turning green (its border, background, outline, shadow or text colour). No text, icon or thicker edge says so. People who cannot tell green from red or from other colours cannot tell which answers were accepted and which still need fixing.',
  fix: 'Add a cue that is not colour: a short text such as "Accepted" next to the field, or a tick icon with a text alternative. Keep the green as an extra cue.',
};

/**
 * Pure check for states/valid-color-only: the field's look after submitting differs from its look
 * before only by a green, and nothing that isn't colour marks it. `needs-review`, not `likely`:
 * F81 names required and error fields, and whether a green "valid" look carries information people
 * need (rather than decoration a text summary already covers) is a judgment a person makes.
 */
export function detectValidColorOnly(
  input: ErrorColorOnlyInput,
): { channels: ErrorChannel[]; family: ColorFamily } | undefined {
  return detectColorOnly(input, 'success');
}
