/**
 * Pure: a real screen reader (VoiceOver or NVDA through Guidepup) confirming state findings
 * (4.1.2) and silent status and error messages (4.1.3) by pressing the control and listening.
 *
 * `confirm.ts` confirms virtual-screen-reader findings from one linear read of the page. The
 * findings here need an action: the reader's focus is moved to the control (a toggle button, a
 * disclosure button, a tab, the button that shows a message), the control is pressed, and what the
 * reader says is compared with the finding. A confirmation raises confidence; a contradiction is
 * recorded next to the finding and turns a `likely` finding into a `needs-review` question (ADR
 * 0015, Amendment 1). Nothing adds or removes a finding or raises a tier: real readers
 * phrase things differently, and a phrase they did or didn't say is evidence, not proof.
 *
 * The browser and reader side (reload, focus, press, read the log) is in `reader-actions.ts`.
 */
import type { Finding } from '@clear-a11y/core';
import { confirmedSpeech, matchSpoken } from './confirm.js';
import { confirmWithScreenReader, type SupportedScreenReader } from './guidepup.js';

/** What a real reader is listened to for. */
export type ReaderCheck =
  /** A status or error message the recorder saw appear silently: the reader must not say it. */
  | 'status'
  /** A button that shows and hides a section with no expanded state: no "expanded"/"collapsed". */
  | 'expanded'
  /** A button that toggles only its look, with no pressed state: no "toggle button"/"pressed". */
  | 'pressed'
  /** A tablist with no selected tab: the first tab is not said to be "selected". */
  | 'selected'
  /** A toggle whose look flips while `aria-pressed`/`aria-checked` stays: no new state said. */
  | 'toggle-state';

/** How one finding is checked with the real reader. */
export interface ReaderPlan {
  check: ReaderCheck;
  /** The element the reader's focus is moved to (keyboard focus; both readers follow it). */
  focus: string;
  /** Presses of that element after it is focused: 0 only focuses it. */
  presses: 0 | 1 | 2;
  /** The control's accessible name: its words are taken out before looking for state words. */
  name?: string;
  /** `status`: the message that appeared. */
  message?: string;
  /**
   * `selected`: Chrome exposes the focused tab as selected on its own (no tab in the tablist
   * carries `aria-selected`), so a "selected" said with focus on the tab is no evidence.
   */
  implicitSelection?: boolean;
  /** `toggle-state`: the control's role and the value its attribute kept. */
  role?: string;
  attribute?: 'aria-pressed' | 'aria-checked';
  stale?: string;
}

/**
 * What the real reader said when its cursor was moved to the control (`focus`) and when it pressed
 * it (`after`), read from the reader's own command log: Guidepup only records what a reader says
 * in answer to a command it sent.
 */
export interface ReaderTranscript {
  focus: readonly string[];
  after: readonly string[];
  /** The page saw a click on the control during the reader's press(es). */
  pressed?: boolean;
  /** The messages of the action's status findings that were on screen after the press. */
  shown?: readonly string[];
}

export type ReaderVerdict = 'confirmed' | 'contradicted' | 'inconclusive';

/**
 * A message shown later than this after the press (ms) isn't checked: the reader's answer to its
 * press is over by then, so a silence would prove nothing.
 */
export const MAX_MESSAGE_DELAY_MS = 1500;
/** Most controls the real reader presses per page view (each one reloads the page). */
export const MAX_READER_ACTIONS = 6;
/** Most words of a message looked for in what the reader said. */
const MAX_MESSAGE_WORDS = 12;
/** Longest text read from a page string before normalizing (bounds the work on hostile input). */
const MAX_TEXT = 2000;

const norm = (s: string) =>
  s
    .slice(0, MAX_TEXT)
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** True when the message came late (`shownAtMs`, ms after the action). */
function late(shownAtMs: unknown): boolean {
  return typeof shownAtMs === 'number' && shownAtMs > MAX_MESSAGE_DELAY_MS;
}

/**
 * How the real reader checks a finding, or undefined when it can't: another rule, a finding in a
 * state the page must be brought back to first (the reader reloads the page), a message shown by
 * typing or a change rather than a press, a message that came late, or evidence without the
 * control to press.
 */
export function readerPlan(f: Finding): ReaderPlan | undefined {
  if (f.page.state !== 'default') return undefined;
  const data = f.evidence.data ?? {};
  if (data['confirmedBy'] !== undefined) return undefined;
  const name = str(f.target.name);
  const named = name ? { name } : {};
  switch (f.ruleId) {
    case 'at/status-message-not-announced':
    case 'at/error-not-announced': {
      const trigger = str(data['trigger']);
      const message = str(data['text']);
      const action = data['action'];
      // Status findings say how the message was shown; error findings come from a submit press.
      if (f.ruleId === 'at/status-message-not-announced' && action !== 'press') return undefined;
      if (!trigger || !message || messageWords(message).length === 0) return undefined;
      if (late(data['shownAtMs'])) return undefined;
      return {
        check: 'status',
        focus: trigger,
        presses: 1,
        message,
      };
    }
    case 'at/expanded-state-missing':
      return {
        check: 'expanded',
        focus: f.target.selector,
        presses: 1,
        ...named,
      };
    case 'at/toggle-state-missing':
      return {
        check: 'pressed',
        focus: f.target.selector,
        presses: 1,
        ...named,
      };
    case 'at/state-missing':
      // The finding points at the tablist; the reader is moved to its first tab. A finding that
      // doesn't say whether Chrome's guess from focus is off is treated as if it were on.
      return {
        check: 'selected',
        focus: `${f.target.selector} [role=tab]`,
        presses: 0,
        implicitSelection: data['implicitSelection'] !== false,
      };
    case 'at/toggle-state-not-updated': {
      const attribute = data['attribute'];
      const press = data['press'];
      const values = data['values'];
      if (attribute !== 'aria-pressed' && attribute !== 'aria-checked') return undefined;
      if (press !== 1 && press !== 2) return undefined;
      const stale = Array.isArray(values) ? str(values[press]) : undefined;
      if (!stale) return undefined;
      return {
        check: 'toggle-state',
        focus: f.target.selector,
        presses: press,
        attribute,
        stale: stale.trim().toLowerCase(),
        ...(f.target.role ? { role: f.target.role } : {}),
        ...named,
      };
    }
    default:
      return undefined;
  }
}

/** The first words of a message, normalized: what the reader must not have said. */
export function messageWords(message: string): string[] {
  return norm(message).split(' ').filter(Boolean).slice(0, MAX_MESSAGE_WORDS);
}

/** One press (or focus) of a control by the real reader, and the findings it checks. */
export interface ReaderAction {
  focus: string;
  presses: 0 | 1 | 2;
  /** The messages of its status findings, to check they were shown again. */
  messages: string[];
  /** Indexes into the findings list, with each finding's plan. */
  findings: { index: number; plan: ReaderPlan }[];
}

/**
 * The actions the real reader takes on a page view: one per control and number of presses (two
 * silent messages from the same button share one press), at most `max`, in finding order.
 */
export function planReaderActions(
  findings: readonly Finding[],
  max: number = MAX_READER_ACTIONS,
): ReaderAction[] {
  const actions = new Map<string, ReaderAction>();
  findings.forEach((f, index) => {
    const plan = readerPlan(f);
    if (!plan) return;
    const key = `${plan.presses}\u0000${plan.focus}`;
    const known = actions.get(key);
    if (known) {
      known.findings.push({ index, plan });
      if (plan.message) known.messages.push(plan.message);
      return;
    }
    if (actions.size >= max) return;
    actions.set(key, {
      focus: plan.focus,
      presses: plan.presses,
      messages: plan.message ? [plan.message] : [],
      findings: [{ index, plan }],
    });
  });
  return [...actions.values()];
}

/** The phrases as normalized word lists, with the control's name taken out of each. */
function wordsOf(phrases: readonly string[], name: string | undefined): string[][] {
  const n = name ? norm(name) : '';
  return phrases.map((p) => {
    let text = ` ${norm(p)} `;
    if (n) text = text.split(` ${n} `).join(' ');
    return text.split(' ').filter(Boolean);
  });
}

/** True when a phrase says `a` (one word) or `a b` (two words in a row). */
function says(words: readonly string[], phrase: string): boolean {
  const want = phrase.split(' ');
  for (let i = 0; i + want.length <= words.length; i++)
    if (want.every((w, j) => words[i + j] === w)) return true;
  return false;
}

/**
 * Which state the reader said, from its words: "on" for a positive word not after "not" (pressed,
 * checked, selected, on), "off" for a negative one or a positive one after "not", "mixed" for a
 * partly checked control. The last state word said wins (readers repeat the control after a press).
 */
export function saidState(
  words: readonly string[],
  positive: readonly string[],
  negative: readonly string[],
): 'on' | 'off' | 'mixed' | undefined {
  let state: 'on' | 'off' | 'mixed' | undefined;
  words.forEach((w, i) => {
    if (w === 'mixed' || ((w === 'half' || w === 'partially') && words[i + 1] === 'checked')) {
      state = 'mixed';
    } else if (positive.includes(w)) {
      if (state === 'mixed' && i > 0 && (words[i - 1] === 'half' || words[i - 1] === 'partially'))
        return;
      state = i > 0 && words[i - 1] === 'not' ? 'off' : 'on';
    } else if (negative.includes(w)) state = 'off';
  });
  return state;
}

/** The state words a reader uses for a toggle, by attribute and role. */
function toggleWords(plan: ReaderPlan): { positive: string[]; negative: string[] } {
  if (plan.attribute === 'aria-pressed') return { positive: ['pressed', 'selected'], negative: [] };
  if (plan.role === 'switch')
    return { positive: ['on', 'checked'], negative: ['off', 'unchecked'] };
  return { positive: ['checked', 'ticked'], negative: ['unchecked', 'unticked'] };
}

const spoke = (phrases: readonly string[]) => phrases.some((p) => norm(p) !== '');

/**
 * Compares what the real reader said with the finding. `confirmed`: the reader behaved as the
 * finding says (the message wasn't said, no state was said, the old state was said). `contradicted`:
 * it said what the finding says it can't (the message, a state word). `inconclusive`: the reader
 * said nothing when its cursor was moved to the control (it may not have been on the page at all),
 * its press never reached the control (`pressed: false`), the message didn't appear again,
 * (for a message) nothing at all was heard after the press, so a silence can't be told from a log
 * that missed the speech, or (for tabs) it said "selected" where Chrome guesses the focused tab
 * is selected because no tab carries `aria-selected`.
 */
export function judgeReaderTranscript(plan: ReaderPlan, t: ReaderTranscript): ReaderVerdict {
  // The reader's press didn't reach the control, so what it said is about something else.
  if (plan.presses > 0 && t.pressed === false) return 'inconclusive';
  const grounded = spoke(t.focus);
  switch (plan.check) {
    case 'status': {
      const words = messageWords(plan.message ?? '');
      if (words.length && matchSpoken(t.after, [words.join(' ')])) return 'contradicted';
      // The press didn't bring the message back: its silence proves nothing.
      if (t.shown && plan.message !== undefined && !t.shown.includes(plan.message))
        return 'inconclusive';
      // Silence counts only when the reader was heard answering its own press: VoiceOver's log
      // can stay empty after a press even when a live region spoke (correct-pattern runs).
      if (!spoke(t.after)) return 'inconclusive';
      return grounded ? 'confirmed' : 'inconclusive';
    }
    case 'expanded':
    case 'pressed':
    case 'selected': {
      const all = wordsOf([...t.focus, ...t.after], plan.name);
      const contradicts = all.some((w) =>
        plan.check === 'expanded'
          ? says(w, 'expanded') || says(w, 'collapsed')
          : plan.check === 'pressed'
            ? says(w, 'toggle button') || says(w, 'pressed')
            : saidState(w, ['selected'], []) === 'on',
      );
      // Chrome says the focused tab is selected when no tab carries aria-selected ("selection
      // follows focus"), whatever panel is showing: the reader's focus put the word there.
      if (contradicts && plan.check === 'selected' && plan.implicitSelection !== false)
        return 'inconclusive';
      if (contradicts) return 'contradicted';
      return grounded ? 'confirmed' : 'inconclusive';
    }
    case 'toggle-state': {
      // The look flipped, so the state it now shows is the other one. Saying it contradicts.
      const shown = plan.stale === 'true' ? 'off' : plan.stale === 'false' ? 'on' : undefined;
      const { positive, negative } = toggleWords(plan);
      const after = wordsOf(t.after, plan.name)
        .map((w) => saidState(w, positive, negative))
        .filter((s) => s !== undefined);
      const last = after.at(-1);
      if (last && (shown ? last === shown : last !== 'mixed')) return 'contradicted';
      return grounded ? 'confirmed' : 'inconclusive';
    }
  }
}

/** "VoiceOver" or "NVDA", as people write them. */
export function readerLabel(reader: SupportedScreenReader): string {
  return reader === 'voiceover' ? 'VoiceOver' : 'NVDA';
}

/** Longest quote of the reader in a question, characters. */
const MAX_QUESTION_QUOTE = 160;

/**
 * The yes/no question for a `likely` finding the real reader contradicted: what it said first, the
 * question last.
 */
export function contradictionQuestion(reader: SupportedScreenReader, said: string): string {
  const flat = said
    .slice(0, MAX_QUESTION_QUOTE * 4)
    .replace(/\s+/g, ' ')
    .trim();
  const quote =
    flat.length > MAX_QUESTION_QUOTE ? `${flat.slice(0, MAX_QUESTION_QUOTE - 1)}…` : flat;
  const heard = quote ? `${readerLabel(reader)} said "${quote}"` : `${readerLabel(reader)} spoke`;
  return `When the scan pressed this control with the real screen reader running, ${heard}, which doesn't match this finding. Listening yourself, is the problem described here still there for screen reader users?`;
}

/**
 * The finding with the real reader's verdict recorded. `confirmed`: higher confidence,
 * `evidence.data.confirmedBy` and `confirmedSpeech`. `contradicted`: `evidence.data.contradictedBy`
 * and `contradictedSpeech`, and a `likely` finding becomes `needs-review` with a question that quotes
 * the reader (`evidence.data.tierBefore` keeps "likely"); a `violation` or `needs-review` keeps its
 * tier, and confidence never changes (ADR 0015, Amendment 1). Either way what the reader
 * said is added to `evidence.announcement` as one line naming the reader ("VoiceOver said: Bold,
 * toggle button / …"), after what was there. `inconclusive`: the finding unchanged. Never adds or
 * removes a finding, and never raises a tier.
 */
export function applyReaderVerdict(
  f: Finding,
  verdict: ReaderVerdict,
  reader: SupportedScreenReader,
  t: ReaderTranscript,
): Finding {
  if (verdict === 'inconclusive') return f;
  const log = [...t.focus, ...t.after];
  const said = confirmedSpeech(
    log,
    log.map((_, i) => i),
  );
  const line = said ? `${readerLabel(reader)} said: ${said.split('\n').join(' / ')}` : undefined;
  const announcement = line
    ? f.evidence.announcement
      ? `${f.evidence.announcement}\n${line}`
      : line
    : f.evidence.announcement;
  const confirmed = verdict === 'confirmed';
  const lower = !confirmed && f.tier === 'likely';
  return {
    ...f,
    confidence: confirmed ? confirmWithScreenReader(f.confidence, true) : f.confidence,
    ...(lower
      ? { tier: 'needs-review' as const, question: contradictionQuestion(reader, said ?? '') }
      : {}),
    evidence: {
      ...f.evidence,
      ...(announcement !== undefined ? { announcement } : {}),
      data: {
        ...f.evidence.data,
        ...(confirmed
          ? { confirmedBy: reader, ...(said ? { confirmedSpeech: said } : {}) }
          : {
              contradictedBy: reader,
              ...(said ? { contradictedSpeech: said } : {}),
              ...(lower ? { tierBefore: 'likely' } : {}),
            }),
      },
    },
  };
}

/**
 * Applies what the real reader said for each action to the findings it checks. `transcripts[i]` is
 * what it said for `actions[i]` (undefined when the action could not be done). Same findings, same
 * order; only a contradicted `likely` finding changes tier, to `needs-review`.
 */
export function confirmByActions(
  findings: readonly Finding[],
  actions: readonly ReaderAction[],
  transcripts: readonly (ReaderTranscript | undefined)[],
  reader: SupportedScreenReader,
): Finding[] {
  const out = [...findings];
  actions.forEach((action, i) => {
    const t = transcripts[i];
    if (!t) return;
    for (const { index, plan } of action.findings) {
      const f = out[index];
      if (f) out[index] = applyReaderVerdict(f, judgeReaderTranscript(plan, t), reader, t);
    }
  });
  return out;
}
