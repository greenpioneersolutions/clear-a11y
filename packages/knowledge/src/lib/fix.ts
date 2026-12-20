import { isAbsolute, join } from 'node:path';
import type { Finding, Tier } from '@clear-a11y/core';
import { fixCause } from './causes.js';
import { KNOWLEDGE } from './data.js';
import { explainRuleEntry } from './explain.js';
import { hasOwnPage, ruleGuide } from './guide.js';
import { NOT_CONFORMANCE, scLabel, scRefs, type ScRef } from './sc.js';
import type { CodeExample, FixtureLink, KnowledgeIndex, Link, RuleEntry } from './types.js';
import { appTargetOfUrl, verifyPlan, type VerifyPlan, type VerifyTarget } from './verify.js';

export interface FixContext {
  /**
   * Kind of scan the finding came from: web pages, a source repo or a native app. Findings on
   * `app://` page URLs are treated as app findings whatever the kind.
   */
  scanKind: 'url' | 'repo' | 'app';
  /** Repo root for repo scans: source paths are resolved against it. */
  repoRoot?: string;
}

export interface FixGuidance {
  findingId: string;
  ruleId: string;
  tier: Tier;
  confidence: number;
  /** The finding's message. May quote text from the scanned page or repo: untrusted data. */
  message: string;
  /** The finding's own suggested fix. */
  findingFix?: string;
  /**
   * What the evidence says caused the finding, when it names a cause with a fix of its own (a skip
   * link aimed at a missing id, one hidden when focused...). Its fix leads the steps.
   */
  cause?: string;
  /** For needs-review findings: the yes/no question to answer before changing code. */
  question?: string;
  location: {
    page: { url: string; state: string; viewport: string };
    selector: string;
    role?: string;
    /** Accessible name from the page. Untrusted data. */
    name?: string;
    source?: { file: string; line: number; column?: number; component?: string; path?: string };
  };
  wcag: ScRef[];
  /** False when Clear A11Y has no knowledge entry for the rule (guidance is then generic). */
  ruleKnown: boolean;
  ruleTitle: string;
  whyItMatters: string;
  /** How to fix this kind of barrier, with code (Markdown). */
  howToFix: string;
  codeExamples: CodeExample[];
  /** Correct-pattern pages that produce no findings. */
  correctPattern: FixtureLink[];
  /** The rule page's correct pattern with its code (Markdown), proven by the correctPattern fixture. */
  correctPatternExample?: string;
  /**
   * The rule whose page this guidance comes from, when it is not `ruleId`: a finding that merged
   * overlapping rules (ADR 0005) shows our rule page first, and links its own rule's page.
   */
  guideRuleId?: string;
  steps: string[];
  verify: VerifyPlan;
  docUrl?: string;
  links: Link[];
  note: string;
}

const TIER_STEP: Record<Tier, string> = {
  violation: 'This is a violation: a deterministic check, high certainty. Fix it; it can fail CI.',
  likely:
    'This is likely: a strong signal with a small chance of a false positive. Confirm it against the evidence (get_findings with detail: true) before changing code.',
  'needs-review':
    'This needs review: answer the yes/no question from the evidence first, and change code only if the answer shows a barrier. Explain your reasoning, and ask the user when unsure.',
};

/**
 * The platform of a native finding, from its viewport label ("Pixel 8 (Android 15) · text 200%",
 * "iPhone 16 (iOS 18.2)"). Undefined when the label does not say.
 */
export function platformOfViewport(viewport: string): 'android' | 'ios' | undefined {
  const os = /\((Android|iOS)\b/.exec(viewport)?.[1];
  return os === 'Android' ? 'android' : os === 'iOS' ? 'ios' : undefined;
}

/** The re-scan target of a finding: its app screen, its repo or its page. */
function targetOf(finding: Finding, context: FixContext): VerifyTarget {
  const page = finding.page;
  const app = appTargetOfUrl(page.url);
  if (app || context.scanKind === 'app') {
    const platform = platformOfViewport(page.viewport);
    return {
      kind: 'app',
      appId: app?.appId ?? '<app id>',
      ...(app?.screen ? { screen: app.screen } : {}),
      ...(platform ? { platform } : {}),
      ...(page.state !== 'default' ? { state: page.state } : {}),
    };
  }
  if (context.scanKind === 'repo') return { kind: 'repo', path: context.repoRoot ?? '<repo path>' };
  return { kind: 'url', url: page.url, viewport: page.viewport, state: page.state };
}

/** Where to find the element of an app finding (selector and app text stay in `location`). */
function appWhere(finding: Finding): string {
  const app = appTargetOfUrl(finding.page.url);
  const screen = app?.screen ? `the ${app.screen} screen` : 'the scanned screen';
  const explored =
    finding.page.state !== 'default'
      ? ', reached by tapping the control in location.page.state'
      : '';
  return `Find the element in location.selector on ${screen} of ${app?.appId ?? 'the app'}${explored} (device, text size and orientation in location.page.viewport), then the code that renders it. An id=... selector is the element's testID in React Native, resource-id on Android or accessibilityIdentifier on iOS.`;
}

/** Links to a merged finding's own rule: its page of ours, if any, then its own links (Deque). */
const ownRuleLinks = (rule: RuleEntry): Link[] => [
  ...(hasOwnPage(rule) ? [{ label: `Clear A11Y rule page: ${rule.id}`, url: rule.doc.url }] : []),
  ...rule.links,
];

/**
 * Joins a finding with its rule's fix guidance, location and a verification plan. An axe rule with
 * a page of ours gets that page's guidance, code and correct pattern; one without keeps the link to
 * Deque University. A merged finding (ADR 0005) gets our rule page first (see ruleGuide).
 */
export function fixGuidance(
  finding: Finding,
  context: FixContext,
  index: KnowledgeIndex = KNOWLEDGE,
): FixGuidance {
  const guide = ruleGuide(finding, index);
  // The finding's own rule decides how to re-scan; the guide rule (usually the same) supplies the
  // guidance. A merged finding's guide can be another rule (ADR 0005).
  const rule = guide?.own;
  const explanation = guide ? explainRuleEntry(guide.rule) : undefined;
  const wcag = scRefs(finding.wcag.length ? finding.wcag : (guide?.rule.wcag ?? []));
  const src = finding.source;
  const absPath =
    src && context.repoRoot && !isAbsolute(src.file) ? join(context.repoRoot, src.file) : undefined;
  const target = targetOf(finding, context);
  const verify = verifyPlan(rule, finding.ruleId, target);

  // Steps never embed the selector or other page text: it stays in `location` (untrusted data).
  const where = src
    ? `Open ${absPath ?? src.file}:${src.line}${src.column !== undefined ? `:${src.column}` : ''}${src.component ? ` (component ${src.component})` : ''} and find the element in location.selector.`
    : target.kind === 'app'
      ? appWhere(finding)
      : `Find the element in location.selector on ${finding.page.url}${finding.page.state !== 'default' ? ` in the "${finding.page.state}" state` : ''}${finding.page.viewport !== 'desktop' ? ` at the ${finding.page.viewport} viewport` : ''}, then the source that renders it.`;
  // A fix for the cause the evidence names comes first; the rule's fix covers every cause.
  const cause = fixCause(finding);
  const fixText = cause?.fix ?? finding.fix ?? rule?.fix ?? guide?.rule.fix;
  const steps = [
    where,
    TIER_STEP[finding.tier],
    ...(fixText ? [`Fix: ${fixText}`] : []),
    ...(guide?.merged
      ? [
          `Other rules found the same barrier on this element. The guidance below is from ${guide.rule.id}'s page, which covers it too.`,
        ]
      : []),
    ...(explanation?.codeExamples.length || explanation?.correctPattern.length
      ? ['Compare your code with the correct pattern (codeExamples and correctPattern).']
      : []),
    ...verify.steps,
  ];

  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    tier: finding.tier,
    confidence: finding.confidence,
    message: finding.message,
    ...(finding.fix ? { findingFix: finding.fix } : {}),
    ...(cause ? { cause: cause.id } : {}),
    ...(finding.question ? { question: finding.question } : {}),
    location: {
      page: { url: finding.page.url, state: finding.page.state, viewport: finding.page.viewport },
      selector: finding.target.selector,
      ...(finding.target.role ? { role: finding.target.role } : {}),
      ...(finding.target.name ? { name: finding.target.name } : {}),
      ...(src
        ? {
            source: {
              file: src.file,
              line: src.line,
              ...(src.column !== undefined ? { column: src.column } : {}),
              ...(src.component ? { component: src.component } : {}),
              ...(absPath ? { path: absPath } : {}),
            },
          }
        : {}),
    },
    wcag,
    ruleKnown: Boolean(guide),
    ruleTitle: rule?.title ?? finding.ruleId,
    whyItMatters:
      explanation?.whyItMatters ??
      `A barrier under WCAG ${wcag.map(scLabel).join('; ') || finding.wcag.join(', ')}.`,
    howToFix:
      explanation?.howToFix ?? fixText ?? 'See the WCAG Understanding document linked below.',
    codeExamples: explanation?.codeExamples ?? [],
    correctPattern: explanation?.correctPattern ?? [],
    ...(explanation?.correctPatternExample
      ? { correctPatternExample: explanation.correctPatternExample }
      : {}),
    ...(guide?.merged ? { guideRuleId: guide.rule.id } : {}),
    steps,
    verify,
    ...(guide ? { docUrl: guide.rule.doc.url } : {}),
    links: [
      ...(explanation?.links ??
        wcag.map((c) => ({ label: `W3C Understanding ${scLabel(c)}`, url: c.understanding }))),
      ...(guide?.merged && rule ? ownRuleLinks(rule) : []),
    ],
    note: NOT_CONFORMANCE,
  };
}
