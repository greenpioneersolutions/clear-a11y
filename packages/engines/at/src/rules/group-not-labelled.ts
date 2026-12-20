import type { RuleMeta, Tier } from '@clear-a11y/core';

export const groupNotLabelledRule: RuleMeta = {
  id: 'at/group-not-labelled',
  engine: 'engine-at',
  wcag: ['1.3.1', '3.3.2'],
  tier: 'likely',
  title: 'Radio or checkbox group with no question',
  description:
    'A set of radio buttons or checkboxes that answer one question has no group name: no <fieldset> with a <legend>, and no role="group" or role="radiogroup" with a name. When the question is shown above the options but not tied to them, screen reader users hear only "Yes, radio button, 1 of 2" and not what they are answering (1.3.1). When no question is shown at all, nobody is told what the options are for (3.3.2).',
  fix: 'Wrap the options in <fieldset> and put the question in its <legend>. For a custom group, use role="radiogroup" (or role="group") with aria-labelledby pointing to the visible question.',
};

/**
 * Answers that only make sense with the question they answer: yes/no, titles, ratings,
 * frequencies, sizes, plain numbers.
 */
const BARE_ANSWER =
  /^(yes|no|maybe|not sure|don'?t know|unsure|n\/?a|none|other|all|some|true|false|agree|disagree|strongly (agree|disagree)|neutral|neither|mr|mrs|ms|miss|mx|dr|prof|sir|madam|male|female|man|woman|never|rarely|sometimes|often|always|daily|weekly|monthly|yearly|annually|low|medium|high|small|large|extra large|poor|fair|good|very good|excellent|bad|ok|okay|\d+([.,]\d+)?\+?|[a-z])\.?$/i;

/**
 * True when the options don't say on their own what is being asked: any of them is a bare
 * answer ("Yes", "Mr.", "Weekly") or two words or fewer ("Red", "Next day"). Options that each
 * read as a whole statement ("Email me about offers") may make sense with no question.
 */
export function optionsNeedQuestion(labels: readonly string[]): boolean {
  if (labels.length === 0) return true;
  return labels.some((raw) => {
    const label = raw.replace(/\s+/g, ' ').trim();
    if (!label || BARE_ANSWER.test(label)) return true;
    return label.split(' ').filter((w) => /\p{L}|\p{N}/u.test(w)).length <= 2;
  });
}

export interface GroupNotLabelledInput {
  /**
   * The group has a name: a <fieldset> with a <legend> (or aria-label/aria-labelledby), or an
   * element with role group or radiogroup and a name.
   */
  named: boolean;
  /** Visible text where the group's question sits (see `findTextBeside`), or '' when none. */
  question: string;
  /** The visible label of each option. */
  optionLabels: readonly string[];
}

export interface GroupNotLabelledResult {
  /** `question-not-linked`: a question is shown but not tied to the group. `no-question`: none shown. */
  kind: 'question-not-linked' | 'no-question';
  wcag: string[];
  tier: Tier;
}

/**
 * Pure analysis for at/group-not-labelled. A named group passes. An unnamed group with a visible
 * question is 1.3.1 (H71, ARIA17: the relationship people see isn't in the code); with no visible
 * question it is 3.3.2 (no instruction says what the options are for). Either way the finding is
 * `likely` when the options need the question to make sense ("Yes"/"No", "Mr."/"Mrs."), and
 * `needs-review` when each option reads as a statement on its own: then the group name may not be
 * needed, and a person decides.
 */
export function detectGroupNotLabelled(
  input: GroupNotLabelledInput,
): GroupNotLabelledResult | null {
  if (input.named) return null;
  const tier: Tier = optionsNeedQuestion(input.optionLabels) ? 'likely' : 'needs-review';
  return input.question.trim()
    ? { kind: 'question-not-linked', wcag: ['1.3.1'], tier }
    : { kind: 'no-question', wcag: ['3.3.2'], tier };
}
