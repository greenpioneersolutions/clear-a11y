import { stableHash, type Finding, type RuleMeta } from '@clear-a11y/core';
import {
  walk,
  type NativeNode,
  type PlatformAuditIssue,
  type ScreenContext,
} from '@clear-a11y/device';
import type { NativeCheck } from '../lib/check.js';
import { ENGINE_NAME } from '../lib/engine-name.js';
import { nativeFinding } from '../lib/finding.js';
import { boundsClose } from './keyboard.js';

/**
 * The platform's own accessibility audit (iOS: Xcode's `performAccessibilityAudit`), reported as
 * `likely` findings. Audit descriptions and element labels are page content: data only.
 */

export const platformAudit: RuleMeta = {
  id: 'native/platform-audit',
  engine: ENGINE_NAME,
  wcag: ['1.1.1', '1.4.3', '1.4.4', '2.5.8', '4.1.2'],
  tier: 'likely',
  title: 'Issue reported by the platform accessibility audit',
  description:
    "Xcode's built-in accessibility audit flagged an element: low contrast, text that doesn't grow with Dynamic Type or gets clipped, a small touch target, or an element with a missing description or wrong trait.",
  fix: 'Fix what the audit describes: raise the text contrast, let text grow and wrap with the system text size, make touch targets at least 24x24pt (44x44pt recommended on iOS), and give elements an accessibilityLabel and the right accessibilityRole (iOS traits).',
};

/** Native platform rules. */
export const platformRules: RuleMeta[] = [platformAudit];

export interface AuditType {
  /** The WCAG criterion the audit type maps to. */
  wcag: string;
  /** What the issue means, in plain words. */
  what: string;
}

/** Audit types the rule reports, and their criterion. Other types are skipped. */
export const AUDIT_TYPES: ReadonlyMap<string, AuditType> = new Map<string, AuditType>([
  ['contrast', { wcag: '1.4.3', what: 'low contrast' }],
  ['dynamicType', { wcag: '1.4.4', what: 'text that does not grow with Dynamic Type' }],
  ['textClipped', { wcag: '1.4.4', what: 'clipped text' }],
  ['hitRegion', { wcag: '2.5.8', what: 'a touch target that is too small' }],
  [
    'sufficientElementDescription',
    { wcag: '4.1.2', what: 'a missing or unclear element description' },
  ],
  ['elementDetection', { wcag: '4.1.2', what: 'an element assistive technology cannot find' }],
  ['trait', { wcag: '4.1.2', what: 'a missing or wrong trait (role)' }],
]);

/** Longest audit description kept in a message; the full text stays in evidence. */
const MAX_DESCRIPTION = 300;

/** The default-snapshot node an audit issue names: by id, then label, then bounds within 2pt. */
export function matchAuditNode(
  issue: PlatformAuditIssue,
  nodes: readonly NativeNode[],
): NativeNode | undefined {
  const id = issue.id?.trim();
  if (id) {
    const byId = nodes.find((n) => n.id === id);
    if (byId) return byId;
  }
  const label = issue.label?.trim();
  if (label) {
    const byLabel = nodes.filter((n) => n.label === label);
    const best = byLabel.find((n) => n.accessible && n.visible) ?? byLabel[0];
    if (best) return best;
  }
  const bounds = issue.bounds;
  if (bounds) return nodes.find((n) => boundsClose(n.bounds, bounds));
  return undefined;
}

/** native/platform-audit */
export function checkPlatformAudit(ctx: ScreenContext): Finding[] {
  const issues = ctx.capture.platformAudit;
  if (!issues || issues.length === 0) return [];
  const snapshot = ctx.capture.default;
  const nodes = walk(snapshot.root);
  const auditName =
    ctx.capture.platform === 'ios'
      ? "Xcode's accessibility audit"
      : 'The platform accessibility audit';
  const out: Finding[] = [];
  for (const issue of issues) {
    const known = AUDIT_TYPES.get(issue.type);
    if (!known) {
      ctx.log.debug(`native/platform-audit: skipped audit type ${JSON.stringify(issue.type)}`, {
        type: issue.type,
      });
      continue;
    }
    const node = matchAuditNode(issue, nodes);
    const description = issue.description.trim();
    const shown =
      description.length > MAX_DESCRIPTION
        ? `${description.slice(0, MAX_DESCRIPTION - 1)}…`
        : description;
    const where = node ? '' : ' on this screen';
    const quoted = shown ? ` Its description: ${JSON.stringify(shown)}.` : '';
    const message = `${auditName} reported ${known.what}${where}.${quoted}`;
    const finding = nativeFinding(ctx, {
      rule: platformAudit,
      snapshot,
      ...(node ? { node } : {}),
      wcag: [known.wcag],
      message,
      confidence: 0.7,
      evidence: {
        data: {
          auditType: issue.type,
          description,
          ...(issue.label ? { label: issue.label } : {}),
          ...(issue.id ? { elementId: issue.id } : {}),
          ...(issue.bounds ? { bounds: issue.bounds } : {}),
        },
      },
    });
    // One finding per audit issue: several issues on one element (or on the screen) keep
    // their own ids instead of collapsing into one when findings are deduplicated by id.
    out.push({ ...finding, id: stableHash([finding.id, issue.type, description].join('|')) });
  }
  return out;
}

export const platformChecks: NativeCheck[] = [checkPlatformAudit];
