import { getSuccessCriterion, recommendationOf, type Finding, type Tier } from '@clear-a11y/core';
import type { FixGuide } from '../guide.js';
import type { RuleInfo } from '../rules.js';
import { whoItAffects } from './affects.js';
import { escapeHtml, linkOrText, safeHttpUrl } from './escape.js';
import { renderFocusPath } from './focus-path.js';
import {
  renderOrderComparison,
  orderBadgesOf,
  orderBadgeText,
  renderOrderBadges,
} from './reading-order.js';
import { tabPressesOf, tabPressesText } from './tab-presses.js';
import {
  reachedHtml,
  suggestedNameOf,
  voiceCommandOf,
  type VoiceCommand,
} from './voice-command.js';

export const TIER_LABEL: Record<Tier, string> = {
  violation: 'Violation',
  likely: 'Likely',
  'needs-review': 'Needs review',
};

export const TIER_PLURAL: Record<Tier, string> = {
  violation: 'Violations',
  likely: 'Likely issues',
  'needs-review': 'Needs review',
};

export const TIER_MEANING: Record<Tier, string> = {
  violation:
    'Measured in code with high certainty. These are real barriers and are allowed to fail CI.',
  likely: 'Strong signal with a small chance of a false positive. Check each one, then fix it.',
  'needs-review':
    'A person has to decide. Each comes with a yes or no question; answer them in the review queue.',
};

export const badge = (tier: Tier): string =>
  `<span class="badge badge-${tier}">${TIER_LABEL[tier]}</span>`;

/** "2.4.3 Focus Order (Level A)" as a link to the W3C Understanding doc when known. */
export function scLink(sc: string): string {
  const info = getSuccessCriterion(sc);
  if (!info) return escapeHtml(sc);
  return `<a href="${escapeHtml(info.understanding)}">${escapeHtml(`${sc} ${info.title}`)}</a> (Level ${info.level})`;
}

/** Path + query of a URL for compact display, or the raw string. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:'
      ? `${u.host}${u.pathname}${u.search}`
      : url;
  } catch {
    return url;
  }
}

export interface RenderedFinding {
  finding: Finding;
  /** Position in the report (1-based); used for ids so they stay unique and stable. */
  n: number;
  rule: RuleInfo | undefined;
  /** Where to read how to fix it (our rule page, or the Deque page of an axe rule). */
  guide?: FixGuide;
  /** Data URI of the screenshot crop, when embedded. */
  screenshot?: string;
  /** Why a screenshot was not embedded, when there was one. */
  screenshotNote?: string;
}

const fact = (term: string, value: string) =>
  `<div class="fact"><dt>${term}</dt><dd>${value}</dd></div>`;

function screenshotAlt(f: Finding): string {
  const name = f.target.name?.trim();
  const what = name
    ? `the ${f.target.role ? `${f.target.role} ` : ''}“${name}”`
    : `the element ${f.target.selector}`;
  const gray = withGrayscale(f) ? ' Left: in colour. Right: the same crop in grayscale.' : '';
  const panels = withFocusPanels(f)
    ? ' Left: without keyboard focus. Middle: with keyboard focus. Right: the pixels that changed, in red.'
    : '';
  const numbered = badgesFor(f)
    ? ` ${orderBadgeText(f)} The lists that follow give the same order as text.`
    : '';
  return `Screenshot crop of ${what} on ${shortUrl(f.page.url)}${f.page.state !== 'default' ? ` (state: ${f.page.state})` : ''}, the element this finding is about.${gray}${panels}${numbered}`;
}

/** The crop has a grayscale copy to its right (engine-states' colour-only findings, 1.4.1). */
const withGrayscale = (f: Finding) => f.evidence.data?.['screenshotGrayscale'] === true;

/** The crop is three panels: without focus, with focus, changed pixels (keyboard/focus-not-visible, 2.4.7). */
const withFocusPanels = (f: Finding) => f.evidence.data?.['screenshotFocusPanels'] === true;

function screenshotCaption(f: Finding): string {
  if (withGrayscale(f)) {
    return 'Screenshot of the element as it appeared during the scan, in colour on the left and in grayscale on the right, as people who see no colour see it.';
  }
  if (withFocusPanels(f)) {
    return 'Screenshots of the element without keyboard focus (left) and with it (middle), and the pixels that changed between them in red (right).';
  }
  if (badgesFor(f)) {
    return `Screenshot of the items as they appeared during the scan. ${orderBadgeText(f)} Follow the numbers from 1 to see the screen reader order on the page.`;
  }
  return 'Screenshot of the element as it appeared during the scan.';
}

/**
 * The numbers drawn on a reading-order finding's crop (#199 item 6). Not on a crop with a
 * grayscale copy or focus panels: those show other things side by side.
 */
const badgesFor = (f: Finding) =>
  withGrayscale(f) || withFocusPanels(f) ? undefined : orderBadgesOf(f);

function evidenceDetails(f: Finding, voice: VoiceCommand | undefined): string {
  const parts: string[] = [];
  const block = (summary: string, body: string) =>
    `<details class="evidence"><summary>${summary}</summary><pre><code>${escapeHtml(body)}</code></pre></details>`;
  // A voice finding's announcement is the command it spoke, shown as "Voice command" in the facts.
  if (f.evidence.announcement && f.evidence.announcement !== voice?.said)
    parts.push(block('Screen reader announcement', f.evidence.announcement));
  if (f.evidence.axTree) parts.push(block('Accessibility tree', f.evidence.axTree));
  if (f.evidence.html) parts.push(block('HTML snippet', f.evidence.html));
  if (f.evidence.data && Object.keys(f.evidence.data).length)
    parts.push(block('Measurements', JSON.stringify(f.evidence.data, null, 2)));
  return parts.join('');
}

/**
 * The fix text a report shows: our rule page's summary for an axe finding we have a page for,
 * else the finding's own fix, else the rule's.
 */
export const fixTextOf = ({ finding, rule, guide }: RenderedFinding): string | undefined =>
  guide?.fix ?? finding.fix ?? rule?.fix;

const guideLink = (link: { label: string; url: string }, ours: boolean) => {
  const url = safeHttpUrl(link.url);
  const text = escapeHtml(link.label);
  return `${url ? `<a href="${escapeHtml(url)}">${text}</a>` : text}${ours ? ' (Clear A11Y rule page)' : ' on Deque University'}`;
};

/**
 * "Fix guide": our rule page, or the axe rule's Deque page when we have none. A merged finding
 * (ADR 0005) shows our rule page first, then its own rule's page.
 */
function guideFact(guide: FixGuide | undefined): string[] {
  if (!guide) return [];
  const m = guide.merged;
  const value = m
    ? `${guideLink(guide.link, guide.ours)}: <code>${escapeHtml(guide.ruleId)}</code> found the same barrier.<br>This finding's rule: ${m.link ? guideLink(m.link, m.ours) : `<code>${escapeHtml(m.ruleId)}</code>`}`
    : guideLink(guide.link, guide.ours);
  return [fact('Fix guide', value)];
}

/**
 * "How to fix" and "Fix guide", plus a separate, labelled "AI-generated suggestion" when the user
 * turned on `ai.recommend` (ADR 0020). The suggestion is never presented as Clear A11Y's own advice.
 */
function fixFacts(item: RenderedFinding): string[] {
  const { finding: f, rule, guide } = item;
  const rec = recommendationOf(f);
  const fixText = fixTextOf(item);
  if (!rec)
    return [...(fixText ? [fact('How to fix', escapeHtml(fixText))] : []), ...guideFact(guide)];
  const from = [rec.provider, rec.model]
    .filter(Boolean)
    .map((s) => `<code>${escapeHtml(s)}</code>`);
  const text =
    rec.text === '' ? 'Make it decorative: <code>alt=""</code>.' : `“${escapeHtml(rec.text)}”`;
  return [
    fact('How to fix', escapeHtml(guide?.fix ?? rule?.fix ?? f.fix)),
    ...guideFact(guide),
    fact(
      'AI-generated suggestion',
      `${text}<br>Written by ${from.join(' ')}. Check it before you use it; it does not change the tier.`,
    ),
  ];
}

/**
 * "Voice command" (what a voice control user says), "What it reached" and "Suggested name", for
 * findings that carry them (#205 item 5). The suggested name is shown on its own because "How to
 * fix" may be our rule page's summary rather than the finding's own fix.
 */
function voiceFacts(f: Finding, voice: VoiceCommand | undefined): string[] {
  const out: string[] = [];
  if (voice) {
    out.push(fact('Voice command', `“${escapeHtml(voice.said)}”`));
    const reached = reachedHtml(voice);
    if (reached) out.push(fact('What it reached', reached));
  }
  const suggested = suggestedNameOf(f);
  if (suggested) out.push(fact('Suggested name', `“${escapeHtml(suggested)}”`));
  return out;
}

/** "Key presses": what reaching the content costs a keyboard user (2.4.1 findings, #206). */
function keyPressFacts(f: Finding): string[] {
  const p = tabPressesOf(f);
  return p ? [fact('Key presses', escapeHtml(tabPressesText(p)))] : [];
}

/** One finding as an `<article>` with an h4 heading. */
export function renderFinding(item: RenderedFinding): string {
  const { finding: f, n, rule } = item;
  const id = `finding-${n}`;
  const title = rule?.title ?? f.ruleId;
  const page = f.page;
  const voice = voiceCommandOf(f);
  const target = [
    `<code>${escapeHtml(f.target.selector)}</code>`,
    f.target.name ? ` named “${escapeHtml(f.target.name)}”` : '',
    f.target.role ? ` (role: ${escapeHtml(f.target.role)})` : '',
  ].join('');
  const facts = [
    fact('Who it affects', escapeHtml(whoItAffects(f.wcag))),
    ...fixFacts(item),
    fact('Element', target),
    ...voiceFacts(f, voice),
    ...keyPressFacts(f),
    fact(
      'Page',
      `${linkOrText(page.url)}<br>State: ${escapeHtml(page.state)} · Viewport: ${escapeHtml(page.viewport)}`,
    ),
    f.source
      ? fact(
          'Source',
          `<code>${escapeHtml(`${f.source.file}:${f.source.line}${f.source.column ? `:${f.source.column}` : ''}`)}</code>${f.source.component ? ` (${escapeHtml(f.source.component)})` : ''}`,
        )
      : '',
    fact(
      'WCAG',
      f.wcag.length ? f.wcag.map(scLink).join('<br>') : 'Best practice (no WCAG criterion)',
    ),
    fact(
      'Detected by',
      `<code>${escapeHtml(f.ruleId)}</code> in ${escapeHtml(f.engine)}, confidence ${Math.round(f.confidence * 100)}%`,
    ),
    f.question
      ? fact(
          'Question for you',
          `${escapeHtml(f.question)}<br><a href="#question-${n}">Answer question ${n}</a>`,
        )
      : '',
  ].join('');

  const badges = item.screenshot ? badgesFor(f) : undefined;
  const img = `<img src="${item.screenshot}" alt="${escapeHtml(screenshotAlt(f))}">`;
  const shot = item.screenshot
    ? badges
      ? `<figure class="shot order-shot"><div class="ob-canvas">${img}${renderOrderBadges(badges)}</div><figcaption>${escapeHtml(screenshotCaption(f))}</figcaption></figure>`
      : `<figure class="shot">${img}<figcaption>${screenshotCaption(f)}</figcaption></figure>`
    : item.screenshotNote
      ? `<p class="note">${escapeHtml(item.screenshotNote)}</p>`
      : '';

  return (
    `<article class="finding" id="${id}" aria-labelledby="${id}-h" data-tier="${f.tier}" data-engine="${escapeHtml(f.engine)}" data-wcag="${escapeHtml(f.wcag.join(' '))}" data-finding-id="${escapeHtml(f.id)}">` +
    `<h4 id="${id}-h">${badge(f.tier)}<span class="visually-hidden">: </span> <span class="finding-title">${escapeHtml(title)}</span></h4>` +
    `<p class="message">${escapeHtml(f.message)}</p>` +
    `<dl class="facts">${facts}</dl>` +
    shot +
    (f.evidence.focusPath?.length ? renderFocusPath(f.evidence.focusPath, id) : '') +
    renderOrderComparison(f, id) +
    evidenceDetails(f, voice) +
    `</article>`
  );
}
