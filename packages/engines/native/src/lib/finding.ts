import {
  createFinding,
  type Evidence,
  type Finding,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';
import {
  nativeSelector,
  snapshotViewport,
  type NativeNode,
  type NativeSnapshot,
  type ScreenContext,
} from '@clear-a11y/device';
import { ENGINE_NAME } from './engine-name.js';

export interface NativeFindingInput {
  rule: RuleMeta;
  /** The snapshot the finding was measured on (sets the viewport: device, text size, orientation). */
  snapshot: Pick<NativeSnapshot, 'fontScale' | 'orientation'>;
  /** The element; omit for screen-level findings (selector "screen"). */
  node?: NativeNode;
  message: string;
  confidence: number;
  /** Defaults to the rule's tier. */
  tier?: Tier;
  /** Defaults to the rule's criteria. */
  wcag?: string[];
  /** Required when the tier is needs-review. */
  question?: string;
  evidence?: Evidence;
}

/** One line describing a node for `evidence.axTree`. Values are page content: data only. */
export function describeNode(node: NativeNode): string {
  const b = node.bounds;
  const parts = [node.type, `role=${node.role}`];
  if (node.label) parts.push(`label=${JSON.stringify(node.label)}`);
  if (node.text && node.text !== node.label) parts.push(`text=${JSON.stringify(node.text)}`);
  if (node.id) parts.push(`id=${node.id}`);
  parts.push(
    `bounds=${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)}x${Math.round(b.height)}`,
  );
  return parts.join(' ');
}

/** Builds a native finding on the capture's `app://` URL with a stable id. */
export function nativeFinding(ctx: ScreenContext, input: NativeFindingInput): Finding {
  const { rule, node } = input;
  return createFinding({
    ruleId: rule.id,
    wcag: input.wcag ?? rule.wcag,
    tier: input.tier ?? rule.tier,
    confidence: input.confidence,
    engine: ENGINE_NAME,
    page: {
      url: ctx.capture.url,
      state: ctx.state,
      viewport: snapshotViewport(ctx.capture.device, input.snapshot),
    },
    target: node
      ? {
          selector: nativeSelector(node),
          role: node.role,
          ...(node.label ? { name: node.label } : {}),
        }
      : { selector: 'screen' },
    evidence: { ...(node ? { axTree: describeNode(node) } : {}), ...input.evidence },
    message: input.message,
    fix: rule.fix,
    ...(input.question ? { question: input.question } : {}),
  });
}
