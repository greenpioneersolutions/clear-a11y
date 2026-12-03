import type { RuleMeta } from '@clear-a11y/core';
import type { Driver } from './driver.js';
import type { Problem, Widget, WidgetKind } from './types.js';

export interface WidgetContractKnowledge {
  name: WidgetKind;
  title: string;
  summary: string;
  interactions: readonly { action: string; expected: string }[];
  relatedRuleIds: readonly string[];
  wcag: readonly string[];
  apgLink: string;
}

export const HORIZONTAL = ['ArrowRight', 'ArrowLeft'] as const;
export const VERTICAL = ['ArrowDown', 'ArrowUp'] as const;

export function defineContract(
  run: (driver: Driver, widget: Widget) => Promise<Problem[]>,
  rules: readonly RuleMeta[],
  metadata: Omit<WidgetContractKnowledge, 'relatedRuleIds' | 'wcag'>,
) {
  return {
    run,
    knowledge: {
      ...metadata,
      relatedRuleIds: rules.map(({ id }) => id),
      wcag: [...new Set(rules.flatMap(({ wcag }) => wcag))],
    },
  };
}
