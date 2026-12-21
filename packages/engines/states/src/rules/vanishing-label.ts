import type { RuleMeta } from '@clear-a11y/core';

export const vanishingLabelRule: RuleMeta = {
  id: 'states/vanishing-label',
  engine: 'engine-states',
  wcag: ['3.3.2'],
  tier: 'likely',
  title: 'Label disappears when someone types',
  description:
    'The only visible text that says what a field is for disappears once someone types into it: a placeholder used as the label, or a label drawn inside the field that hides instead of moving above it. While typing, and when checking the form afterwards, people no longer see what the field asks for. People with memory or attention difficulties, and screen magnifier users who see one field at a time, are most affected.',
  fix: 'Give the field a visible <label> that stays on screen while it has a value. A floating label is fine if it moves above or beside the field instead of hiding. Use the placeholder only for an example, if at all.',
};

/** How a piece of visible text relates to the field. */
export type LabelTextHow = 'label' | 'nearby' | 'button';

/** One piece of visible text that may say what the field is for. */
export interface LabelText {
  text: string;
  /** `label`: a <label> or aria-labelledby element; `nearby`: other text next to the field; `button`: a button or link next to it. */
  how: LabelTextHow;
  selector: string;
}

/** The visible text around a field at one moment. */
export interface LabelReading {
  /** The placeholder, when the field is empty and the placeholder is drawn; otherwise empty. */
  placeholder: string;
  texts: LabelText[];
  /** The field holds a value. */
  hasValue: boolean;
}

export interface VanishingLabelInput {
  /** Before typing: the field is empty. */
  before: LabelReading;
  /** After typing a value, with the field still focused. */
  after: LabelReading;
  /**
   * The field has a name from somewhere other than its placeholder (a <label>, even a hidden one,
   * aria-label or aria-labelledby). Without one, at/placeholder-only-label reports the field.
   */
  otherName: boolean;
}

export interface VanishingLabelHit {
  /** `placeholder`: the placeholder was the only visible label; `label`: visible label text hid. */
  kind: 'placeholder' | 'label';
  /** The text that was shown before typing and is gone after. */
  lost: string[];
}

/**
 * Words a button uses when it says what its single field takes ("Search", "Find", "Look up",
 * "Apply code", "Track order"): G167 lets such a button label the field. A local copy of the
 * idea behind engine-at's `namesFieldPurpose` (engines never import each other).
 */
const PURPOSE =
  /^(?:search|find|look ?up|apply (?:a |the |your )?(?:code|coupon|voucher|promo code|discount code|gift card)|redeem (?:a |the |your )?(?:code|voucher|gift card)|track (?:my |your |an? )?(?:order|parcel|package|delivery|shipment)|check (?:a |your )?(?:postcode|zip code|availability))\b/i;

/** True when a button's text names what its field takes (G167), not only an action ("Go"). */
export function namesFieldPurpose(text: string): boolean {
  return PURPOSE.test(text.slice(0, 120).replace(/\s+/g, ' ').trim());
}

/** The texts that identify the field: labels, nearby text, and buttons that name its purpose. */
export function identifying(reading: LabelReading): LabelText[] {
  return reading.texts.filter(
    (t) => t.text.trim() !== '' && (t.how !== 'button' || namesFieldPurpose(t.text)),
  );
}

/**
 * Pure check for states/vanishing-label. The field showed visible text that said what it is for
 * before typing (a label or nearby text, or else a placeholder), and after typing a value no
 * visible text identifies it at all. A label that moves above the field stays visible, so it is
 * not reported; nor is a field whose only name is its placeholder (at/placeholder-only-label).
 */
export function detectVanishingLabel(input: VanishingLabelInput): VanishingLabelHit | undefined {
  const { before, after } = input;
  if (before.hasValue || !after.hasValue) return undefined;
  if (identifying(after).length > 0) return undefined;
  const shown = identifying(before);
  if (shown.length > 0) return { kind: 'label', lost: shown.map((t) => t.text) };
  if (before.placeholder.trim() && input.otherName) {
    return { kind: 'placeholder', lost: [before.placeholder.trim()] };
  }
  return undefined;
}
