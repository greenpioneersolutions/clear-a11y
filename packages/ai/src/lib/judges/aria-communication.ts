import type { AnnouncementObservation, PageContext } from '@clear-a11y/browser';
import { isFormInvalidState } from './error-clarity.js';
import { isAmbiguousLabelInName } from './label-in-name.js';
import { ensureToolkit } from './page-toolkit.js';
import {
  isDefaultState,
  quote,
  takeUpTo,
  type Candidate,
  type Judge,
  type SetMember,
} from './types.js';

/** The issue kinds the prompt asks for, one per question it answers. */
export const ARIA_COMMUNICATION_ISSUES = [
  /** 1. Does it communicate at all? Generic, vague, empty of meaning. */
  'unclear',
  /** 2. Does it say the right thing for this control or state? */
  'wrong',
  /** 3. Does it help the user follow the process (step, progress, what's next)? */
  'process-missing',
  'other',
] as const;
export type AriaCommunicationIssue = (typeof ARIA_COMMUNICATION_ISSUES)[number];

export type CommunicationKind = 'label' | 'description' | 'message';

/** One label, description or message as read from the page (deterministic). */
export interface RawCommunication {
  selector: string;
  kind: CommunicationKind;
  /** The text assistive technology gets: the accessible name, description or message. */
  text: string;
  role: string;
  /** label: visible text of the control. description: the control's name. message: trigger name. */
  visibleText: string;
  /** label: aria-label or aria-labelledby. description: aria-describedby. message: announced or on-screen. */
  source: 'aria-label' | 'aria-labelledby' | 'aria-describedby' | 'announced' | 'on-screen';
  politeness?: 'polite' | 'assertive';
  /** Messages: what triggered it (press, submit, replay) and the control's name. */
  trigger?: { action: string; name: string; role: string };
  /** Text of the enclosing paragraph, list item, cell or form group. */
  context: string;
  heading: string;
  html: string;
}

/** Words that say nothing when they are the whole label. */
const GENERIC_LABELS = new Set([
  'button',
  'link',
  'icon',
  'image',
  'click',
  'click here',
  'here',
  'more',
  'menu item',
  'item',
  'control',
  'action',
  'submit',
  'go',
  'ok',
  'toggle',
  'open',
  'select',
  'input',
  'field',
  'text',
  'label',
]);

/** Roles whose name labels a container, so it is not compared with the visible text. */
const CONTAINER_ROLES = new Set([
  'nav',
  'navigation',
  'region',
  'section',
  'dialog',
  'alertdialog',
  'progressbar',
  'progress',
  'group',
  'form',
]);

/** Messages that say what happened but not to what, or nothing at all. */
const GENERIC_MESSAGES = new Set([
  'done',
  'success',
  'successful',
  'saved',
  'updated',
  'changed',
  'complete',
  'completed',
  'ok',
  'error',
  'failed',
  'failure',
  'invalid',
  'warning',
  'loading',
  'please wait',
  'submitted',
  'sent',
  'next',
  'step',
  'thank you',
  'thanks',
]);

/** Descriptions that point somewhere instead of saying something. */
const POINTING =
  /\b(see|refer to|as shown|shown)\b.*\b(above|below|left|right|here|there)\b|^(above|below|info|information|help|details|more info|hint|note)$/i;

const ERROR_WORDS =
  /\b(error|invalid|failed|failure|wrong|incorrect|required|missing|not allowed|try again)\b/i;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const wordCount = (s: string) => (norm(s) ? norm(s).split(' ').length : 0);

/**
 * Suspicion score (0 = not sent). Deterministic, so the same page sends the same candidates:
 * - labels: generic words, one or two characters, or text that differs from the visible label
 *   in a way label-in-name doesn't already ask about;
 * - descriptions: pointing ("see above") or one or two vague words;
 * - messages: generic ("Done", "Error"), two words or fewer, or step text without a position.
 */
export function communicationScore(item: RawCommunication): number {
  const n = norm(item.text);
  if (!n) return 0;
  if (item.kind === 'label') {
    if (GENERIC_LABELS.has(n)) return 3;
    if (n.length <= 2) return 2;
    // Landmarks, dialogs and progress bars are named for what they are, not for their content.
    if (CONTAINER_ROLES.has(item.role)) return 0;
    const visible = norm(item.visibleText);
    if (!visible) return 0;
    if (isAmbiguousLabelInName(item.visibleText, item.text)) return 0; // label-in-name asks
    if (visible === n || ` ${n} `.includes(` ${visible} `)) return 0;
    return 2; // the name says something other than what the control shows
  }
  if (item.kind === 'description') {
    if (POINTING.test(item.text.trim())) return 3;
    return wordCount(item.text) <= 2 ? 2 : 0;
  }
  if (GENERIC_MESSAGES.has(n)) return 3;
  if (wordCount(item.text) <= 2) return 2;
  if (/\bstep\b/i.test(item.text) && !/\b\d+\s*(of|\/)\s*\d+\b/i.test(item.text)) return 2;
  return 0;
}

/**
 * Highest score first, then page order; drops duplicates and zero scores. Calls `capped` when
 * `limit` dropped a suspicious item. Pure.
 */
export function pickCommunicationCandidates(
  items: readonly RawCommunication[],
  limit: number,
  capped?: () => void,
): RawCommunication[] {
  const seen = new Set<string>();
  const suspicious = items
    .map((item, i) => ({ item, i, score: communicationScore(item) }))
    .filter(({ item, score }) => {
      const key = `${item.kind}|${item.selector}|${norm(item.text)}`;
      if (score === 0 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.score - a.score || a.i - b.i);
  // The limit counts members: the one request carries at most `limit` of them.
  return takeUpTo(suspicious, limit, capped)
    .sort((a, b) => a.i - b.i)
    .map(({ item }) => item);
}

/** WCAG for one member: labels 2.4.6 and 4.1.2, error messages 3.3.1, status messages 4.1.3. */
export function wcagFor(item: Pick<RawCommunication, 'kind' | 'text' | 'politeness' | 'role'>): {
  wcag: string[];
  maxTier?: 'needs-review';
} {
  if (item.kind === 'label') return { wcag: ['2.4.6', '4.1.2'] };
  if (item.kind === 'description') return { wcag: ['2.4.6'] };
  const isError =
    ERROR_WORDS.test(item.text) || item.role === 'alert' || item.politeness === 'assertive';
  if (isError) return { wcag: ['3.3.1'] };
  // 4.1.3 requires status messages to be exposed; whether one says enough is a judgment the
  // success criterion only arguably covers, so a person decides (needs-review at most).
  return { wcag: ['4.1.3'], maxTier: 'needs-review' };
}

interface PageRead {
  items: RawCommunication[];
  pageTitle: string;
  mainHeading: string;
  /** Progress hints on the page: aria-current="step", progress bars, "Step 2 of 4" text. */
  progress: string[];
}

/** Runs in the page. Reads labels, descriptions and messages, resolving observation triggers. */
function readPage(
  observed: Array<Pick<AnnouncementObservation, 'text' | 'region' | 'politeness' | 'trigger'>>,
): PageRead {
  const h = window.__clearA11y!;
  const t = window.__clearA11yAi!;
  const visible = (el: Element) => h.isVisible(el) && !t.hidden(el);
  const contextOf = (el: Element) => {
    const group = el.closest('p, li, td, th, dd, fieldset, [role=group], form, section');
    return group ? t.clean((group as HTMLElement).innerText, 300) : '';
  };
  const roleOf = (el: Element) => el.getAttribute('role') ?? el.tagName.toLowerCase();
  const items: RawCommunication[] = [];
  // Errors tied to invalid fields are error-clarity's question.
  const errorIds = new Set(
    Array.from(document.querySelectorAll('[aria-invalid=true]')).flatMap((f) =>
      `${f.getAttribute('aria-errormessage') ?? ''} ${f.getAttribute('aria-describedby') ?? ''}`
        .split(/\s+/)
        .filter(Boolean),
    ),
  );

  const controls = Array.from(
    document.querySelectorAll(
      'button, a[href], input, select, textarea, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option], [role=slider], [role=combobox], [role=progressbar], nav, [role=navigation], [role=region], [role=dialog]',
    ),
  )
    .filter(visible)
    .slice(0, 300);
  for (const el of controls) {
    const visibleText =
      el instanceof HTMLInputElement
        ? el.type === 'submit' || el.type === 'button'
          ? el.value
          : ''
        : t.clean((el as HTMLElement).innerText, 120);
    const name = t.name(el);
    const base = {
      selector: h.selector(el),
      role: roleOf(el),
      context: contextOf(el),
      heading: t.headingBefore(el),
      html: h.snippet(el),
    };
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) {
      items.push({
        ...base,
        kind: 'label',
        text: name,
        visibleText,
        source: el.hasAttribute('aria-labelledby') ? 'aria-labelledby' : 'aria-label',
      });
    }
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    if (ids.length && !ids.some((id) => errorIds.has(id))) {
      const desc = t.describedBy(el);
      if (desc)
        items.push({
          ...base,
          kind: 'description',
          text: desc,
          visibleText: name,
          source: 'aria-describedby',
        });
    }
  }

  const triggerOf = (sel: string | undefined) => {
    if (!sel) return undefined;
    let el: Element | null = null;
    try {
      el = document.querySelector(sel);
    } catch {
      el = null;
    }
    return el ? { name: t.name(el), role: roleOf(el) } : { name: '', role: '' };
  };
  for (const o of observed) {
    let region: Element | null = null;
    try {
      region = document.querySelector(o.region);
    } catch {
      region = null;
    }
    const trig = triggerOf(o.trigger?.selector);
    items.push({
      selector: o.region,
      kind: 'message',
      text: t.clean(o.text, 300),
      role: region ? roleOf(region) : 'status',
      visibleText: trig?.name ?? '',
      source: 'announced',
      politeness: o.politeness,
      ...(o.trigger && trig
        ? { trigger: { action: o.trigger.action, name: trig.name, role: trig.role } }
        : {}),
      context: region ? contextOf(region) : '',
      heading: region ? t.headingBefore(region) : '',
      html: region ? h.snippet(region) : '',
    });
  }
  // Messages on screen in this state (a status after a replayed submit, a standing alert).
  for (const el of Array.from(
    document.querySelectorAll(
      '[role=status], [role=alert], [aria-live]:not([aria-live=off]), output',
    ),
  )) {
    if (!visible(el) || errorIds.has(el.id)) continue;
    const text = t.clean((el as HTMLElement).innerText, 300);
    if (!text) continue;
    items.push({
      selector: h.selector(el),
      kind: 'message',
      text,
      role: roleOf(el),
      visibleText: '',
      source: 'on-screen',
      politeness:
        el.getAttribute('aria-live') === 'assertive' || el.getAttribute('role') === 'alert'
          ? 'assertive'
          : 'polite',
      context: contextOf(el),
      heading: t.headingBefore(el),
      html: h.snippet(el),
    });
  }

  const progress = [
    ...Array.from(document.querySelectorAll('[aria-current=step]')).map(
      (el) => `current step: ${t.name(el)}`,
    ),
    ...Array.from(document.querySelectorAll('[role=progressbar], progress')).map((el) =>
      `progress: ${el.getAttribute('aria-valuetext') ?? el.getAttribute('aria-valuenow') ?? (el as HTMLProgressElement).value ?? ''} ${t.name(el)}`.trim(),
    ),
    ...(document.body.innerText.match(/\bstep\s+\d+\s+(?:of|\/)\s+\d+[^\n]{0,60}/gi) ?? []),
  ]
    .map((s) => t.clean(s, 120))
    .filter(Boolean)
    .slice(0, 5);
  const h1 = document.querySelector('h1, [role=heading][aria-level="1"]');
  return {
    items,
    pageTitle: document.title,
    mainHeading: h1 ? t.clean((h1 as HTMLElement).innerText, 200) : '',
    progress,
  };
}

const KIND_TEXT: Record<CommunicationKind, string> = {
  label: 'accessible name',
  description: 'description',
  message: 'message',
};

const ISSUE_TEXT: Record<AriaCommunicationIssue, string> = {
  unclear: 'does not tell assistive technology users anything they can act on',
  wrong: 'says the wrong thing for this control or state',
  'process-missing':
    'does not help users follow the process (which step, how far along, what comes next)',
  other: 'does not communicate what it should',
};

export const issueOfCommunication = (raw: string | undefined): AriaCommunicationIssue =>
  (ARIA_COMMUNICATION_ISSUES as readonly string[]).includes(raw ?? '')
    ? (raw as AriaCommunicationIssue)
    : 'other';

type ItemInput = {
  n: number;
  kind: CommunicationKind;
  text: string;
  role: string;
  source: RawCommunication['source'];
};
const itemOf = (c: Candidate, n: number) => (c.input['items'] as ItemInput[] | undefined)?.[n - 1];

/**
 * Reviews what assistive technology users are told: ARIA labels and descriptions, and the live
 * region, status and alert messages the announcement recorder heard (ADR 0018). Three questions
 * per item: does it communicate, is it the right thing for this control or state, and does it
 * help the user follow the process. Candidates are picked in code (generic labels, labels that
 * differ from the visible text, pointing descriptions, messages without context); errors tied to
 * invalid fields stay with error-clarity, symbol and abbreviation labels with label-in-name.
 */
export const ariaCommunicationJudge: Judge = {
  id: 'aria-communication',
  wcag: ['2.4.6', '4.1.2', '3.3.1', '4.1.3'],
  title: 'ARIA label or message does not communicate what users need',
  promptVersion: 1,
  fix: 'Say what the control does or what happened, in words that fit this control and state: name the thing ("Remove Waxed jacket from basket", not "Button"), say what was saved or what failed and how to fix it, and give the step and what comes next ("Step 2 of 4: Delivery").',
  runsIn: (ctx) => isDefaultState(ctx) || isFormInvalidState(ctx),
  async select(ctx: PageContext, { limit, capped }) {
    await ensureToolkit(ctx.page);
    const observed = (ctx.observations?.() ?? [])
      .filter((o) => o.kind === 'announcement')
      .slice(0, 50)
      .map((o) => ({
        text: o.text,
        region: o.region,
        politeness: o.politeness,
        ...(o.trigger ? { trigger: o.trigger } : {}),
      }));
    const read = await ctx.page.evaluate(readPage, observed);
    const picked = pickCommunicationCandidates(read.items, limit, capped);
    if (!picked.length) return [];
    const members: SetMember[] = picked.map((p) => ({
      selector: p.selector,
      role: p.role,
      name: p.text,
      ...(p.html ? { html: p.html } : {}),
      ...wcagFor(p),
    }));
    const items = picked.map((p, i) => ({
      n: i + 1,
      kind: p.kind,
      text: p.text,
      role: p.role,
      source: p.source,
      ...(p.kind === 'label' ? { visibleText: p.visibleText } : {}),
      ...(p.kind === 'description' ? { controlName: p.visibleText } : {}),
      ...(p.politeness ? { politeness: p.politeness } : {}),
      ...(p.trigger ? { trigger: p.trigger } : {}),
      context: p.context,
      heading: p.heading,
    }));
    return [
      {
        selector: picked[0]!.selector,
        input: {
          pageTitle: read.pageTitle,
          mainHeading: read.mainHeading,
          state: ctx.state,
          progress: read.progress,
          items,
        },
        members,
      },
    ];
  },
  subject: () => 'These labels and messages',
  failMessage: (_c, v) =>
    `The page's ARIA labels and messages do not tell assistive technology users what they need: ${v.reason}`,
  question: () =>
    'Do these labels and messages tell a screen reader user what each control does and what happened?',
  set: {
    issues: ARIA_COMMUNICATION_ISSUES,
    memberInput: (c, n) => itemOf(c, n),
    memberSubject: (c, _m, n) => {
      const item = itemOf(c, n);
      return item ? `The ${KIND_TEXT[item.kind]} ${quote(item.text)}` : 'This item';
    },
    memberFailMessage: (c, _m, n, item) => {
      const it = itemOf(c, n);
      const what = it ? `The ${KIND_TEXT[it.kind]} ${quote(it.text)}` : 'This item';
      const who =
        it?.kind === 'message'
          ? 'Screen reader users hear this message instead of seeing what changed.'
          : 'Screen reader and speech-input users get this text instead of what the control shows.';
      return `${what} ${ISSUE_TEXT[issueOfCommunication(item.issue)]}: ${item.reason} ${who}`;
    },
    memberQuestion: (c, _m, n) => {
      const it = itemOf(c, n);
      if (!it) return 'Does this tell a screen reader user what they need?';
      return it.kind === 'message'
        ? `Does the message ${quote(it.text)} tell a screen reader user what happened and what to do next?`
        : `Does the ${KIND_TEXT[it.kind]} ${quote(it.text)} tell a screen reader user what this ${it.role} does here?`;
    },
  },
};
