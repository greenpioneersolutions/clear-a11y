import type { PageContext } from '@clear-a11y/browser';
import {
  createFinding,
  type Evidence,
  type Finding,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';
import { ENGINE_NAME } from './engine-name.js';

export interface VoiceFindingOptions {
  selector: string;
  role?: string;
  name?: string;
  message: string;
  confidence: number;
  evidence: Evidence;
  wcag?: string[];
  question?: string;
  /** Overrides the rule's fix, for a remedy worked out for this control. */
  fix?: string;
  /** Overrides the rule's tier, when how sure we are depends on the control (never `violation`). */
  tier?: Exclude<Tier, 'violation'>;
}

/** Builds a validated engine-voice finding from rule metadata and what the simulation saw. */
export function voiceFinding(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  rule: RuleMeta,
  o: VoiceFindingOptions,
): Finding {
  return createFinding({
    ruleId: rule.id,
    wcag: o.wcag ?? rule.wcag,
    tier: o.tier ?? rule.tier,
    confidence: o.confidence,
    engine: ENGINE_NAME,
    page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    target: {
      selector: o.selector,
      ...(o.role ? { role: o.role } : {}),
      ...(o.name ? { name: o.name.slice(0, 200) } : {}),
    },
    message: o.message,
    fix: o.fix ?? rule.fix,
    evidence: o.evidence,
    ...(o.question ? { question: o.question } : {}),
  });
}

export const quote = (s: string, max = 80): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};
