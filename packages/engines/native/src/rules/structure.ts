import type { Finding, FocusStop, Rect, RuleMeta } from '@clear-a11y/core';
import {
  nativeSelector,
  screenReaderStops,
  visibleText,
  walk,
  type NativeNode,
  type Platform,
  type ScreenContext,
} from '@clear-a11y/device';
import type { NativeCheck } from '../lib/check.js';
import { ENGINE_NAME } from '../lib/engine-name.js';
import { describeNode, nativeFinding } from '../lib/finding.js';
import { labelContains, normalizeText } from '../lib/text.js';

const rule = (r: Omit<RuleMeta, 'engine'>): RuleMeta => ({ ...r, engine: ENGINE_NAME });

export const missingLabelRule = rule({
  id: 'native/missing-label',
  wcag: ['1.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Native control or image without an accessibility label',
  description:
    'A button or other control (or a meaningful image) has no accessibility label and no text inside it, so screen reader users hear only its role, or nothing, and cannot tell what it does.',
  fix: 'Give the control a short label that says what it does: accessibilityLabel in React Native, contentDescription on Android, accessibilityLabel on iOS. Hide decorative images from screen readers instead.',
});

export const labelInNameRule = rule({
  id: 'native/label-in-name',
  wcag: ['2.5.3'],
  tier: 'likely',
  title: 'Native control label does not include its visible text',
  description:
    'The accessibility label of a control does not contain the text shown on it, so speech control users who say what they see ("tap Send") cannot activate it, and screen reader users hear a different name than the one on screen.',
  fix: 'Start the accessibility label with the visible text, word for word (visible "Send": label "Send" or "Send message"), or remove the label so the visible text is used.',
});

export const duplicateLabelRule = rule({
  id: 'native/duplicate-label',
  wcag: ['2.4.6'],
  tier: 'needs-review',
  title: 'Several native controls share the same label',
  description:
    'Two or more controls on the screen have the same accessibility label. When they do different things (three "More" buttons for three items), screen reader and speech control users cannot tell them apart.',
  fix: 'Make each label unique and descriptive: "More about Blue shoes" instead of "More". The visible text can stay short as long as the label starts with it.',
});

export const missingRoleRule = rule({
  id: 'native/missing-role',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Native control without a role',
  description:
    'Something people can tap exposes no role, so screen readers do not announce it as a button, link, switch or other control, and users may not know they can activate it.',
  fix: 'Set the role: accessibilityRole="button" (or "link", "switch"...) in React Native, a Button class name in the AccessibilityNodeInfo on Android, the button trait on iOS.',
});

export const swipeOrderRule = rule({
  id: 'native/swipe-order',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: 'Screen reader order differs from the visual order',
  description:
    'Swiping with a screen reader reaches an element after one that is drawn below it, so the order people hear differs from the order they see. When the order carries meaning (steps, a form), the screen becomes hard to follow.',
  fix: 'Put views in the tree in the order they appear on screen instead of moving them with absolute positioning. If the visual position has to differ, reorder the views or set the traversal order explicitly.',
});

/** Native structure rules: labels, roles and reading order. */
export const structureRules: RuleMeta[] = [
  missingLabelRule,
  labelInNameRule,
  duplicateLabelRule,
  missingRoleRule,
  swipeOrderRule,
];

/** At most this many swipe-order findings per screen: past that, one review covers the pattern. */
export const MAX_SWIPE_ORDER_FINDINGS = 5;
/** Points the next stop must sit above the previous one before the order counts as reversed. */
const SWIPE_ORDER_TOLERANCE = 8;

/** Rules only consider elements that are on screen and usable. */
const isCandidate = (n: NativeNode): boolean => n.visible && n.enabled;

/**
 * Can a screen reader speak it? Anything but whitespace, icon-font glyphs (Unicode private use,
 * read as nothing or "unlabeled") and invisible format characters.
 */
const speakable = (s: string): boolean => /[^\s\p{Co}\p{Cf}]/u.test(s);

/** Images by role, or by platform class (android.widget.ImageButton, XCUIElementTypeImage). */
const isImageLike = (n: NativeNode): boolean => n.role === 'image' || n.type.includes('Image');

/**
 * Nothing a screen reader could announce as the node's name: no speakable label or text on the
 * node or anywhere inside it. Text inside a control (a container named by its children) counts
 * as a name, so only truly empty controls are reported.
 */
function hasNoName(node: NativeNode): boolean {
  return !walk(node).some((n) => n.visible && (speakable(n.label) || speakable(n.text)));
}

/**
 * The text a control draws itself: its own text and that of its visible descendants, skipping
 * nested controls (they have names of their own).
 */
export function controlText(node: NativeNode): string {
  const parts: string[] = [];
  const visit = (n: NativeNode, top: boolean): void => {
    if (!top && n.actionable) return;
    if (n.visible && n.text.trim()) parts.push(n.text.trim());
    for (const c of n.children) visit(c, false);
  };
  visit(node, true);
  return parts.join(' ');
}

/**
 * Did the developer set the label, rather than the platform deriving it from the visible text?
 * Android: a non-empty `content-desc`. iOS: a label that differs from the text the element draws.
 */
export function hasExplicitLabel(node: NativeNode, platform: Platform): boolean {
  if (!node.label.trim()) return false;
  if (platform === 'android') return (node.attributes['content-desc'] ?? '').trim() !== '';
  return node.label.trim() !== visibleText(node).trim();
}

/**
 * Is `next` clearly above `prev` on screen (its bottom at least 8pt above the top of `prev`)
 * while their horizontal ranges overlap? Side-by-side columns read one after the other are not
 * a reversal.
 */
export function readsUpward(prev: Rect, next: Rect): boolean {
  if (next.y + next.height > prev.y - SWIPE_ORDER_TOLERANCE) return false;
  return next.x < prev.x + prev.width && prev.x < next.x + next.width;
}

/** Short, single-line text for messages and questions. App content: quoted, never interpreted. */
function quote(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
}

/** What a stop is called in messages: its label, else its text, else its selector. */
const nameOf = (n: NativeNode): string => quote(n.label || visibleText(n) || nativeSelector(n));

const roleNoun = (n: NativeNode): string =>
  n.role === 'none' || n.role === 'text' ? 'control' : n.role;

/** native/missing-label: accessible controls (and images) with nothing to announce as a name. */
export function checkMissingLabel(ctx: ScreenContext): Finding[] {
  const snapshot = ctx.capture.default;
  const out: Finding[] = [];
  for (const n of walk(snapshot.root)) {
    if (!isCandidate(n) || !n.accessible) continue;
    if (n.actionable) {
      const wcag = isImageLike(n) ? ['1.1.1', '4.1.2'] : ['4.1.2'];
      if (speakable(n.label)) {
        ctx.recordPass?.({
          ruleId: missingLabelRule.id,
          wcag,
          selector: nativeSelector(n),
          evidence: { axTree: describeNode(n) },
        });
        continue;
      }
      if (!hasNoName(n)) continue;
      out.push(
        nativeFinding(ctx, {
          rule: missingLabelRule,
          snapshot,
          node: n,
          tier: 'violation',
          confidence: 0.95,
          wcag,
          message: `This ${roleNoun(n)} has no accessibility label and no text, so screen reader users hear only its role (or nothing) and cannot tell what it does.`,
        }),
      );
    } else if (n.role === 'image' && hasNoName(n)) {
      out.push(
        nativeFinding(ctx, {
          rule: missingLabelRule,
          snapshot,
          node: n,
          tier: 'likely',
          confidence: 0.7,
          wcag: ['1.1.1'],
          message:
            'This image is exposed to screen readers but has no accessibility label, so users hear "image" (or nothing) and miss what it shows. If it is decorative, hide it from screen readers instead.',
        }),
      );
    }
  }
  return out;
}

/** native/label-in-name: a developer-set label that does not contain the control's visible text. */
export function checkLabelInName(ctx: ScreenContext): Finding[] {
  const snapshot = ctx.capture.default;
  const out: Finding[] = [];
  for (const n of walk(snapshot.root)) {
    if (!isCandidate(n) || !n.actionable) continue;
    if (!hasExplicitLabel(n, snapshot.platform)) continue;
    const visible = controlText(n);
    if (!normalizeText(visible) || labelContains(n.label, visible)) continue;
    out.push(
      nativeFinding(ctx, {
        rule: labelInNameRule,
        snapshot,
        node: n,
        confidence: 0.85,
        message: `The visible text "${quote(visible)}" is not part of the accessibility label "${quote(n.label)}". Speech control users who say what they see cannot activate it, and screen reader users hear a different name than the one shown.`,
        evidence: { data: { label: n.label, visibleText: visible } },
      }),
    );
  }
  return out;
}

/** native/duplicate-label: one review question per group of controls sharing a label. */
export function checkDuplicateLabel(ctx: ScreenContext): Finding[] {
  const snapshot = ctx.capture.default;
  const groups = new Map<string, NativeNode[]>();
  for (const n of walk(snapshot.root)) {
    if (!isCandidate(n) || !n.accessible || !n.actionable) continue;
    const key = normalizeText(n.label);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const out: Finding[] = [];
  for (const [first, ...rest] of groups.values()) {
    if (!first || rest.length === 0) continue;
    const count = rest.length + 1;
    const label = quote(first.label);
    out.push(
      nativeFinding(ctx, {
        rule: duplicateLabelRule,
        snapshot,
        node: first,
        confidence: 0.5,
        message: `${count} controls on this screen are all labeled "${label}". If they do different things, screen reader and speech control users cannot tell them apart.`,
        question: `Do all ${count} controls labeled "${label}" do the same thing?`,
        evidence: { data: { count, others: rest.map((n) => nativeSelector(n)) } },
      }),
    );
  }
  return out;
}

/**
 * Android class of a view that may still have a role the page source cannot show. React Native
 * reports roles without an Android widget class (link, header, summary...) as a plain
 * `android.view.View` and announces them through a role description UiAutomator2 does not list;
 * a pressable without any role is reported as `android.view.ViewGroup`.
 */
const ROLE_HIDDEN_CLASS = 'android.view.View';

/** Names quoted in a grouped missing-role question; the rest are counted. */
export const MAX_ROLE_QUESTION_NAMES = 3;

const ROLE_QUESTION = 'Does TalkBack announce a role (such as "button" or "link")';

/**
 * The review question for Android plain Views that may hide their role. One element gets its own
 * question; several on a screen share one, since they usually come from the same component.
 */
function hiddenRoleQuestion(nodes: readonly NativeNode[]): string {
  if (nodes.length === 1) {
    const name = quote(nodes[0]?.label || nodes[0]?.text || '');
    return name ? `${ROLE_QUESTION} for "${name}"?` : `${ROLE_QUESTION} for this control?`;
  }
  const names = nodes.map((n) => quote(n.label || n.text)).filter(Boolean);
  const shown = names.slice(0, MAX_ROLE_QUESTION_NAMES).map((name) => `"${name}"`);
  const more = nodes.length - shown.length;
  const list = shown.length ? `: ${shown.join(', ')}${more ? ` and ${more} more` : ''}` : '';
  return `${ROLE_QUESTION} for each of these ${nodes.length} controls${list}?`;
}

/**
 * native/missing-role: accessible, tappable elements that expose no role. Android plain Views
 * (see `ROLE_HIDDEN_CLASS`) get one review question per screen, not one each: a React Native
 * screen with a list of links would otherwise ask the same question once per link.
 */
export function checkMissingRole(ctx: ScreenContext): Finding[] {
  const snapshot = ctx.capture.default;
  const out: Finding[] = [];
  const hidden: NativeNode[] = [];
  const message =
    'This element can be tapped but has no role, so screen readers do not announce it as a button, link or other control, and users may not know they can activate it.';
  for (const n of walk(snapshot.root)) {
    if (!isCandidate(n) || !n.accessible || !n.actionable || n.role !== 'none') continue;
    if (snapshot.platform === 'android' && n.type === ROLE_HIDDEN_CLASS) {
      hidden.push(n);
      continue;
    }
    out.push(
      nativeFinding(ctx, { rule: missingRoleRule, snapshot, node: n, confidence: 0.8, message }),
    );
  }
  const [first, ...rest] = hidden;
  if (first) {
    out.push(
      nativeFinding(ctx, {
        rule: missingRoleRule,
        snapshot,
        node: first,
        tier: 'needs-review',
        confidence: 0.4,
        message: rest.length
          ? `${hidden.length} elements on this screen can be tapped but show no role in the page source. React Native reports links and headings this way, so TalkBack may still announce a role; if it does not, users may not know they can activate them.`
          : message,
        question: hiddenRoleQuestion(hidden),
        ...(rest.length
          ? {
              evidence: {
                data: { count: hidden.length, others: rest.map((n) => nativeSelector(n)) },
              },
            }
          : {}),
      }),
    );
  }
  return out;
}

const focusStop = (n: NativeNode, index: number, backward: boolean): FocusStop => ({
  index,
  selector: nativeSelector(n),
  role: n.role,
  rect: n.bounds,
  ...(n.label ? { name: n.label } : {}),
  ...(backward ? { backward } : {}),
});

/** native/swipe-order: consecutive screen reader stops where the next one is drawn above. */
export function checkSwipeOrder(ctx: ScreenContext): Finding[] {
  const snapshot = ctx.capture.default;
  const stops = screenReaderStops(snapshot.root).filter(isCandidate);
  const out: Finding[] = [];
  let prev: NativeNode | undefined;
  let index = 0;
  for (const next of stops) {
    if (out.length >= MAX_SWIPE_ORDER_FINDINGS) break;
    if (prev && readsUpward(prev.bounds, next.bounds)) {
      const before = nameOf(prev);
      const after = nameOf(next);
      out.push(
        nativeFinding(ctx, {
          rule: swipeOrderRule,
          snapshot,
          node: next,
          confidence: 0.55,
          message: `The screen reader reads "${after}" after "${before}", but "${after}" is drawn above it. People who see the screen and use a screen reader meet the content in a different order than it is shown.`,
          question: `Is it right that the screen reader reads "${after}" after "${before}", although it is above it on screen?`,
          evidence: {
            focusPath: [focusStop(prev, index - 1, false), focusStop(next, index, true)],
            data: { previous: nativeSelector(prev) },
          },
        }),
      );
    }
    prev = next;
    index++;
  }
  return out;
}

/** The five structure checks, all on the screen's default snapshot. */
export const structureChecks: NativeCheck[] = [
  checkMissingLabel,
  checkLabelInName,
  checkDuplicateLabel,
  checkMissingRole,
  checkSwipeOrder,
];
